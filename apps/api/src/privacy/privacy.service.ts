import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@payvo/db';
import {
  CUSTOMER_LOOKUP_LIMIT,
  type CustomerDataSummary,
  type CustomerErasureResult,
  type PaymentStatus,
  type RetentionPolicy,
} from '@payvo/schemas';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { apiError } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { ENV, type Env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';

const DAY_MS = 86_400_000;
const OPEN_MANDATE = ['pending', 'active'] as const;
const ENDED_MANDATE = `('failed', 'canceled', 'expired')`;
/** Customer fields inside webhook event payloads (see prisma/pii.ts). */
const CUSTOMER_FIELDS = new Set(['customerEmail', 'customerName']);

/** Each erasure or lookup is audited under this, with a pseudonymous id, never the address. */
const ENTITY = 'Customer';

/** `merchantId` null: every merchant (staff). */
type Scope = string | null;

/**
 * Customer data rights and retention (docs/SECURITY.md, S5; Singapore PDPA, India DPDP).
 * Payments, sessions and mandates are financial records and stay; what goes is the customer's
 * email and name on them, and in the webhook events that copied them.
 */
@Injectable()
export class PrivacyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  retention(): RetentionPolicy {
    return { customerDataDays: this.env.CUSTOMER_DATA_RETENTION_DAYS, webhookEventDays: this.env.WEBHOOK_EVENT_RETENTION_DAYS };
  }

  /** What Payvo holds about a customer (an access request, or the check before erasing). */
  async find(actor: Actor, email: string, merchantId: Scope, meta: RequestMeta): Promise<CustomerDataSummary> {
    const where = this.where(email, merchantId);
    const [payments, checkoutSessions, mandates, openMandates, recent] = await Promise.all([
      this.prisma.payment.count({ where }),
      this.prisma.checkoutSession.count({ where }),
      this.prisma.mandate.count({ where }),
      this.prisma.mandate.count({ where: { ...where, status: { in: [...OPEN_MANDATE] } } }),
      this.prisma.payment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: CUSTOMER_LOOKUP_LIMIT,
        select: { id: true, amount: true, currency: true, status: true, createdAt: true, merchant: { select: { legalName: true } } },
      }),
    ]);
    await this.audit.record({ actor, merchantId, action: 'privacy.customer_lookup', entityType: ENTITY, entityId: this.ref(email), after: { payments, checkoutSessions, mandates }, meta });
    return {
      email,
      payments,
      checkoutSessions,
      mandates,
      openMandates,
      recentPayments: recent.map((p) => ({
        id: p.id,
        merchant: merchantId ? null : p.merchant.legalName,
        amount: Number(p.amount),
        currency: p.currency,
        status: p.status as PaymentStatus,
        createdAt: p.createdAt.toISOString(),
      })),
    };
  }

  /** Removes the customer's email and name everywhere in scope. Refused while a mandate is open. */
  async erase(actor: Actor, email: string, merchantId: Scope, meta: RequestMeta): Promise<CustomerErasureResult> {
    const where = this.where(email, merchantId);
    const open = await this.prisma.mandate.count({ where: { ...where, status: { in: [...OPEN_MANDATE] } } });
    if (open) {
      throw apiError(409, 'OPEN_MANDATES', `This customer has ${open} pending or active mandate${open === 1 ? '' : 's'}. Cancel ${open === 1 ? 'it' : 'them'} first: an open mandate needs the customer's details to collect.`);
    }
    return this.prisma.$transaction(async (tx) => {
      const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
      const owned = [
        ...ids(await tx.payment.findMany({ where, select: { id: true } })),
        ...ids(await tx.checkoutSession.findMany({ where, select: { id: true } })),
        ...ids(await tx.mandate.findMany({ where, select: { id: true } })),
      ];
      // The blind index goes with the email (prisma/pii.ts), so the customer can't be found again.
      const payments = (await tx.payment.updateMany({ where, data: { customerEmail: null } })).count;
      const checkoutSessions = (await tx.checkoutSession.updateMany({ where, data: { customerEmail: null } })).count;
      const mandates = (await tx.mandate.updateMany({ where, data: { customerEmail: null, customerName: null } })).count;
      const webhookEvents = await this.scrubEvents(tx, owned);

      const result = { payments, checkoutSessions, mandates, webhookEvents };
      await this.audit.record({ actor, merchantId, action: 'privacy.customer_erased', entityType: ENTITY, entityId: this.ref(email), after: { ...result }, meta }, tx);
      return result;
    });
  }

  /**
   * Retention: customer details older than CUSTOMER_DATA_RETENTION_DAYS are removed and webhook
   * events older than WEBHOOK_EVENT_RETENTION_DAYS deleted. Returns what it removed.
   */
  async applyRetention(): Promise<CustomerErasureResult> {
    const now = this.clock.now().getTime();
    const customerCutoff = new Date(now - this.env.CUSTOMER_DATA_RETENTION_DAYS * DAY_MS);
    const eventCutoff = new Date(now - this.env.WEBHOOK_EVENT_RETENTION_DAYS * DAY_MS);
    // Raw SQL: setting NULL needs no encryption, and "IS NOT NULL" can't go through the PII filter guard.
    const [payments, checkoutSessions, mandates, webhookEvents] = await this.prisma.$transaction([
      this.prisma.$executeRaw`UPDATE "Payment" SET "customerEmail" = NULL, "customerEmailHash" = NULL
        WHERE "createdAt" < ${customerCutoff} AND "customerEmail" IS NOT NULL`,
      this.prisma.$executeRaw`UPDATE "CheckoutSession" SET "customerEmail" = NULL, "customerEmailHash" = NULL
        WHERE "createdAt" < ${customerCutoff} AND "status" <> 'open' AND "customerEmail" IS NOT NULL`,
      this.prisma.$executeRawUnsafe(
        `UPDATE "Mandate" SET "customerEmail" = NULL, "customerEmailHash" = NULL, "customerName" = NULL
         WHERE "updatedAt" < $1 AND "status"::text IN ${ENDED_MANDATE} AND ("customerEmail" IS NOT NULL OR "customerName" IS NOT NULL)`,
        customerCutoff,
      ),
      // Deliveries go with their event (ON DELETE CASCADE).
      this.prisma.$executeRaw`DELETE FROM "OutboxEvent" WHERE "createdAt" < ${eventCutoff}`,
    ]);
    return { payments, checkoutSessions, mandates, webhookEvents };
  }

  /** Removes the customer fields from stored webhook events about these records. */
  private async scrubEvents(tx: Prisma.TransactionClient, recordIds: string[]): Promise<number> {
    if (!recordIds.length) return 0;
    const events = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "OutboxEvent" WHERE "payload"->'data'->>'id' = ANY(${recordIds})`;
    for (const { id } of events) {
      const { payload } = await tx.outboxEvent.findUniqueOrThrow({ where: { id }, select: { payload: true } });
      await tx.outboxEvent.update({ where: { id }, data: { payload: withoutCustomer(payload) as Prisma.InputJsonValue } });
    }
    return events.length;
  }

  private where(email: string, merchantId: Scope) {
    return { customerEmailHash: this.prisma.pii.emailHash(email), ...(merchantId ? { merchantId } : {}) };
  }

  /** A stable, non-reversible reference for the audit log (the blind index, shortened). */
  private ref(email: string): string {
    return `cust_${this.prisma.pii.emailHash(email).slice(0, 16)}`;
  }
}

function withoutCustomer(value: Prisma.JsonValue): Prisma.JsonValue {
  if (Array.isArray(value)) return value.map(withoutCustomer);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, CUSTOMER_FIELDS.has(k) ? null : withoutCustomer(v ?? null)]));
}
