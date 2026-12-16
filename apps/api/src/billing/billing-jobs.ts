import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import type { Invoice, Prisma } from '@payvo/db';
import {
  BILLING_CYCLE_LABELS,
  PAST_DUE_AFTER_DAYS,
  PAYMENT_TERMS_DAYS,
  REMINDER_DAYS_OVERDUE,
  formatMoney,
  invoiceNumber,
  type Currency,
} from '@payvo/schemas';
import { AuditService, SYSTEM } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { publicId } from '../common/ids.js';
import { Poller } from '../common/poller.js';
import { ENV, type Env } from '../config/env.js';
import { EmailService, type InvoiceEmail } from '../email/email.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { addDays } from '../common/dates.js';
import { nextPeriodStart } from './billing-period.js';
import { invoiceUrl } from './billing-views.js';
import { BILLING_STATUSES } from './plans.service.js';
import { OWNERS } from '../merchants/merchant-roles.js';

/** Work items per run; a full batch means "run again right away". */
const BATCH = 50;

type EmailClaim = 'issuedEmailAt' | 'receiptEmailAt';

/**
 * The billing clock: issues each subscription's invoice when its period starts, emails invoices
 * and receipts, sends reminders 3 and 7 days after the due date, and flags subscriptions Past Due
 * 14 days after it (owner decision 2026-12-13: flag for admins, never suspend automatically).
 * Every step is a compare-and-set, so concurrent runs and replicas never double-bill or double-send.
 */
@Injectable()
export class BillingJobs {
  private readonly log = new Logger(BillingJobs.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** One pass over everything due. True when a batch was full (more work is waiting). */
  async runOnce(): Promise<boolean> {
    const due = await this.prisma.subscription.findMany({
      where: { status: { in: [...BILLING_STATUSES] }, nextBillingAt: { lte: this.clock.now() } },
      select: { id: true },
      take: BATCH,
    });
    for (const { id } of due) await this.issueNext(id);
    const sent = await this.sendPendingEmails({});
    await this.sendReminders();
    await this.flagPastDue();
    return due.length === BATCH || sent === BATCH;
  }

  /** Issues whatever one subscription owes now and emails it (after create or edit). */
  async billNow(subscriptionId: string): Promise<void> {
    while (await this.issueNext(subscriptionId));
    await this.sendPendingEmails({ subscriptionId });
  }

  /** Emails a receipt for an invoice paid just now, if not already sent. */
  async sendReceipt(invoiceId: string): Promise<void> {
    await this.sendPendingEmails({ id: invoiceId });
  }

  /** Invoices the period starting at nextBillingAt, if it has started. */
  private issueNext(subscriptionId: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const now = this.clock.now();
      const s = await tx.subscription.findUnique({ where: { id: subscriptionId }, include: { plan: { select: { name: true } } } });
      if (!s || s.status === 'canceled' || !s.nextBillingAt || s.nextBillingAt > now) return false;
      const start = s.nextBillingAt;
      const end = nextPeriodStart(start, s.cycle, s.anchorDay);
      const { count } = await tx.subscription.updateMany({
        where: { id: s.id, nextBillingAt: start },
        data: { currentPeriodStart: start, currentPeriodEnd: end, nextBillingAt: end },
      });
      if (count === 0) return false;
      const invoice = await tx.invoice.create({
        data: {
          id: publicId('inv'),
          merchantId: s.merchantId,
          subscriptionId: s.id,
          currency: s.currency,
          amount: s.amount,
          description: `${s.plan.name} plan · ${BILLING_CYCLE_LABELS[s.cycle]}`,
          periodStart: start,
          periodEnd: end,
          issuedAt: now,
          dueAt: addDays(now, PAYMENT_TERMS_DAYS),
          createdAt: now,
        },
      });
      await this.audit.record(
        { actor: SYSTEM, merchantId: s.merchantId, action: 'invoice.issued', entityType: 'Invoice', entityId: invoice.id, after: { subscriptionId: s.id, amount: Number(s.amount), currency: s.currency, periodStart: start.toISOString() } },
        tx,
      );
      return true;
    });
  }

  /** New invoices (still open) and receipts (paid) not yet emailed. Returns how many were tried. */
  private async sendPendingEmails(where: Prisma.InvoiceWhereInput): Promise<number> {
    const [issued, paid] = await Promise.all([
      this.prisma.invoice.findMany({ where: { ...where, status: 'open', issuedEmailAt: null }, take: BATCH }),
      this.prisma.invoice.findMany({ where: { ...where, status: 'paid', receiptEmailAt: null }, take: BATCH }),
    ]);
    for (const i of issued) await this.sendOnce(i, 'issuedEmailAt', (to, e) => this.email.sendInvoiceIssued(to, e));
    for (const i of paid) await this.sendOnce(i, 'receiptEmailAt', (to, e) => this.email.sendInvoicePaid(to, e, formatDate(i.paidAt!)));
    return Math.max(issued.length, paid.length);
  }

  private async sendReminders(): Promise<void> {
    const now = this.clock.now();
    for (const [sent, days] of REMINDER_DAYS_OVERDUE.entries()) {
      const due = await this.prisma.invoice.findMany({ where: { status: 'open', remindersSent: sent, dueAt: { lte: addDays(now, -days) } }, take: BATCH });
      for (const i of due) {
        // Claim the reminder; a failed send is not retried (the next one, or the admin, follows up).
        const { count } = await this.prisma.invoice.updateMany({ where: { id: i.id, status: 'open', remindersSent: sent }, data: { remindersSent: sent + 1 } });
        if (count) await this.toOwners(i, (to, e) => this.email.sendInvoiceReminder(to, e, days)).catch(() => undefined);
      }
    }
  }

  private async flagPastDue(): Promise<void> {
    const now = this.clock.now();
    const late = await this.prisma.invoice.findMany({
      where: { status: 'open', dueAt: { lte: addDays(now, -PAST_DUE_AFTER_DAYS) }, subscription: { status: 'active' } },
      select: { subscriptionId: true, merchantId: true },
      distinct: ['subscriptionId'],
      take: BATCH,
    });
    for (const { subscriptionId, merchantId } of late) {
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.subscription.updateMany({ where: { id: subscriptionId, status: 'active' }, data: { status: 'past_due', pastDueAt: now } });
        if (count) {
          await this.audit.record({ actor: SYSTEM, merchantId, action: 'subscription.past_due', entityType: 'Subscription', entityId: subscriptionId, after: { status: 'past_due' } }, tx);
        }
      });
    }
  }

  /** Claims `field`, sends, and releases the claim if sending failed (so the next run retries). */
  private async sendOnce(i: Invoice, field: EmailClaim, send: (to: string, e: InvoiceEmail) => Promise<void>): Promise<void> {
    const { count } = await this.prisma.invoice.updateMany({ where: { id: i.id, [field]: null }, data: { [field]: this.clock.now() } });
    if (count === 0) return;
    try {
      await this.toOwners(i, send);
    } catch {
      await this.prisma.invoice.update({ where: { id: i.id }, data: { [field]: null } });
    }
  }

  private async toOwners(i: Invoice, send: (to: string, e: InvoiceEmail) => Promise<void>): Promise<void> {
    const merchant = await this.prisma.merchant.findUniqueOrThrow({
      where: { id: i.merchantId },
      include: { users: { where: { ...OWNERS, status: 'ACTIVE' }, select: { email: true } } },
    });
    const e: InvoiceEmail = {
      legalName: merchant.legalName,
      number: invoiceNumber(i.seq, i.issuedAt),
      amount: formatMoney(Number(i.amount), i.currency as Currency),
      description: i.description,
      dueDate: formatDate(i.dueAt),
      url: invoiceUrl(this.env.CHECKOUT_APP_URL, i.id),
    };
    for (const u of merchant.users) await send(u.email, e);
    if (!merchant.users.length) this.log.warn(`Invoice ${e.number}: merchant ${merchant.id} has no active owner to email`);
  }
}

/** "20 Dec 2026" (UTC). */
const formatDate = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Runs BillingJobs in the background (off with BACKGROUND_JOBS=false; tests call runOnce). */
@Injectable()
export class BillingWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly poller: Poller;

  constructor(
    jobs: BillingJobs,
    @Inject(ENV) private readonly env: Env,
  ) {
    this.poller = new Poller(BillingWorker.name, env.BILLING_POLL_MS, () => jobs.runOnce());
  }

  onApplicationBootstrap() {
    if (this.env.BACKGROUND_JOBS) this.poller.start();
  }

  onApplicationShutdown() {
    return this.poller.stop();
  }
}
