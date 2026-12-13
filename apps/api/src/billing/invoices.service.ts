import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@payvo/db';
import {
  invoiceNumber,
  type Country,
  type Currency,
  type InvoiceListQuery,
  type InvoiceView,
  type MarkInvoicePaid,
  type MerchantBilling,
  type PublicInvoiceView,
} from '@payvo/schemas';
import type { Actor } from '../audit/audit.service.js';
import { CheckoutService } from '../checkout/checkout.service.js';
import { Clock } from '../common/clock.js';
import { apiError, notFound } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { ENV, type Env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { BillingJobs } from './billing-jobs.js';
import { startOfUtcDay, utcDay } from '../common/dates.js';
import { PLATFORM_ACCOUNT_ID, PLATFORM_MERCHANT_ID, invoiceUrl, isOverdue, toInvoiceView, toSubscriptionView } from './billing-views.js';
import { InvoiceSettlement } from './invoice-settlement.js';

const INVOICE_ID = /^inv_[A-Za-z0-9_-]{20}$/;
const MERCHANT = { merchant: { select: { id: true, legalName: true } } } as const;
/** An invoice's pay page lasts this long; "Pay now" reuses it while it has at least 5 minutes left. */
const PAY_SESSION_MINUTES = 60;
const PAY_SESSION_REUSE_MS = 5 * 60_000;

/**
 * Payvo's invoices to merchants: admin list and manual settlement, the public hosted invoice
 * page (pay.payvo.io/i/…) and its "Pay now", which collects the invoice through Payvo's own
 * hosted checkout under the platform billing account.
 */
@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settlement: InvoiceSettlement,
    private readonly checkout: CheckoutService,
    private readonly jobs: BillingJobs,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async list(q: InvoiceListQuery): Promise<InvoiceView[]> {
    const now = this.clock.now();
    const status: Prisma.InvoiceWhereInput =
      q.status === 'overdue' ? { status: 'open', dueAt: { lt: now } } : q.status ? { status: q.status } : {};
    const rows = await this.prisma.invoice.findMany({
      where: { ...status, ...(q.merchantId ? { merchantId: q.merchantId } : {}) },
      include: MERCHANT,
      orderBy: { seq: 'desc' },
      take: 500,
    });
    return rows.map((i) => this.view(i));
  }

  /** Bank transfer or other payment received outside Payvo checkout. */
  async markPaid(id: string, body: MarkInvoicePaid, actor: Actor, meta: RequestMeta): Promise<InvoiceView> {
    const invoice = await this.find(id);
    const paidAt = utcDay(body.paidOn);
    if (paidAt < startOfUtcDay(invoice.issuedAt) || paidAt > this.clock.now()) {
      throw apiError(400, 'VALIDATION_FAILED', 'The payment date must be between the invoice date and today', { issues: [{ path: 'paidOn', message: 'Between the invoice date and today' }] });
    }
    const paid = await this.prisma.$transaction((tx) => this.settlement.markPaid(tx, id, { via: body.via, reference: body.reference, paidAt }, actor, meta));
    if (!paid) throw notOpen(invoice.status);
    await this.jobs.sendReceipt(id);
    return this.view(await this.find(id));
  }

  async void(id: string, reason: string, actor: Actor, meta: RequestMeta): Promise<InvoiceView> {
    const invoice = await this.find(id);
    const voided = await this.prisma.$transaction((tx) => this.settlement.void(tx, id, reason, actor, meta));
    if (!voided) throw notOpen(invoice.status);
    return this.view(await this.find(id));
  }

  // ── hosted invoice page (public; the invoice id is the credential) ──

  async publicView(id: string): Promise<PublicInvoiceView> {
    const i = await this.findPublic(id);
    const merchant = await this.prisma.merchant.findUniqueOrThrow({ where: { id: i.merchantId }, select: { legalName: true, country: true } });
    const now = this.clock.now();
    const payOnline =
      i.status === 'open' &&
      (await this.checkout.availableMethods({ methods: [], country: merchant.country, currency: i.currency, mode: this.env.BILLING_CHECKOUT_MODE })).length > 0;
    return {
      id: i.id,
      number: invoiceNumber(i.seq, i.issuedAt),
      status: i.status,
      overdue: isOverdue(i, now),
      billedTo: { legalName: merchant.legalName, country: merchant.country as Country },
      description: i.description,
      periodStart: i.periodStart.toISOString(),
      periodEnd: i.periodEnd.toISOString(),
      currency: i.currency as Currency,
      amount: Number(i.amount),
      issuedAt: i.issuedAt.toISOString(),
      dueAt: i.dueAt.toISOString(),
      paidAt: i.paidAt?.toISOString() ?? null,
      paidVia: i.paidVia,
      bankTransfer: i.status === 'open' && this.env.BILLING_BANK_TRANSFER.trim() ? this.env.BILLING_BANK_TRANSFER.trim() : null,
      payOnline,
    };
  }

  /** "Pay now": a hosted checkout session for the invoice (reused while it is fresh). */
  async payUrl(id: string): Promise<{ url: string }> {
    const i = await this.findPublic(id);
    if (i.status !== 'open') throw apiError(409, 'INVALID_STATE', i.status === 'paid' ? 'This invoice is already paid' : 'This invoice was cancelled');
    const now = this.clock.now();
    const fresh = await this.prisma.checkoutSession.findFirst({
      where: { invoiceId: id, status: 'open', expiresAt: { gt: new Date(now.getTime() + PAY_SESSION_REUSE_MS) } },
      orderBy: { createdAt: 'desc' },
    });
    if (fresh) return { url: `${this.env.CHECKOUT_APP_URL.replace(/\/$/, '')}/c/${fresh.id}` };

    const merchant = await this.prisma.merchant.findUniqueOrThrow({ where: { id: i.merchantId }, select: { country: true } });
    const page = invoiceUrl(this.env.CHECKOUT_APP_URL, id);
    const { session } = await this.checkout.create(
      { merchantId: PLATFORM_MERCHANT_ID, accountId: PLATFORM_ACCOUNT_ID, mode: this.env.BILLING_CHECKOUT_MODE },
      {
        amount: Number(i.amount),
        currency: i.currency as Currency,
        country: merchant.country as Country,
        reference: invoiceNumber(i.seq, i.issuedAt),
        description: `Payvo · ${i.description}`,
        successUrl: page,
        cancelUrl: page,
        expiresInMinutes: PAY_SESSION_MINUTES,
        metadata: { invoiceId: id },
      },
      `invoice:${id}:${randomUUID()}`,
      id,
    );
    return { url: session.url };
  }

  // ── merchant app ──

  async forMerchant(merchantId: string): Promise<MerchantBilling> {
    const [sub, invoices] = await Promise.all([
      this.prisma.subscription.findUnique({ where: { merchantId }, include: { merchant: { select: { id: true, legalName: true, country: true } }, plan: { select: { id: true, name: true, custom: true } } } }),
      this.prisma.invoice.findMany({ where: { merchantId, status: { not: 'void' } }, include: MERCHANT, orderBy: { seq: 'desc' }, take: 24 }),
    ]);
    const s = sub && toSubscriptionView(sub, 0);
    return {
      subscription: s && { plan: s.plan, cycle: s.cycle, currency: s.currency, amount: s.amount, status: s.status, nextBillingAt: s.nextBillingAt, currentPeriodEnd: s.currentPeriodEnd },
      invoices: invoices.map((row) => {
        const v = this.view(row);
        return { id: v.id, number: v.number, status: v.status, overdue: v.overdue, currency: v.currency, amount: v.amount, description: v.description, issuedAt: v.issuedAt, dueAt: v.dueAt, paidAt: v.paidAt, url: v.url };
      }),
    };
  }

  // ── internals ──

  private view(i: Parameters<typeof toInvoiceView>[0]): InvoiceView {
    return toInvoiceView(i, this.clock.now(), this.env.CHECKOUT_APP_URL);
  }

  private async find(id: string) {
    const i = await this.prisma.invoice.findUnique({ where: { id }, include: MERCHANT });
    if (!i) throw notFound('Invoice');
    return i;
  }

  private async findPublic(id: string) {
    const i = INVOICE_ID.test(id) ? await this.prisma.invoice.findUnique({ where: { id } }) : null;
    if (!i) throw notFound('Invoice');
    return i;
  }
}

const notOpen = (status: string) => apiError(409, 'INVALID_STATE', status === 'paid' ? 'This invoice is already paid' : 'This invoice was voided');
