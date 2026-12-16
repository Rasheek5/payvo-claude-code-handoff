import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { Prisma, type PaymentMode } from '@payvo/db';
import { SETTLEMENT_DELAY_DAYS, formatMoney, type BankAccount, type Currency } from '@payvo/schemas';
import { Clock } from '../common/clock.js';
import { addDays, startOfUtcDay } from '../common/dates.js';
import { publicId } from '../common/ids.js';
import { Poller } from '../common/poller.js';
import { ENV, type Env } from '../config/env.js';
import { EmailService } from '../email/email.service.js';
import { OWNERS } from '../merchants/merchant-roles.js';
import { OnboardingData } from '../onboarding/onboarding-data.js';
import { PrismaService, type Db } from '../prisma/prisma.service.js';
import { SecretBox } from '../secrets/secret-box.service.js';
import { SettlementPayouts } from './settlement-payouts.js';
import { bankContext } from './settlement-views.js';

/** One payout batch: a merchant sub-account, mode and currency. */
interface Key {
  merchantId: string;
  accountId: string;
  mode: PaymentMode;
  currency: string;
}
const keyOf = (k: Key) => `${k.accountId}|${k.mode}|${k.currency}`;

/** Thrown inside the claim transaction to roll back a batch whose net turned out not positive. */
class NothingToPay extends Error {}

const formatDate = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/**
 * Daily payouts (owner decisions 2026-12-13): one settlement per merchant account, mode and currency
 * for payments that succeeded before the cut-off (T+2), less refunds that succeeded before it
 * and the vendor fee stored on each payment. Lines are claimed by setting their settlementId,
 * so each payment and refund is paid out exactly once. A batch whose net is not positive is
 * skipped; its lines roll into a later day.
 */
@Injectable()
export class SettlementJobs {
  private readonly log = new Logger(SettlementJobs.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly onboarding: OnboardingData,
    private readonly box: SecretBox,
    private readonly email: EmailService,
    private readonly clock: Clock,
  ) {}

  /** Payments that succeeded before this instant are due today. */
  cutoff(now = this.clock.now()): Date {
    return addDays(startOfUtcDay(now), -(SETTLEMENT_DELAY_DAYS - 1));
  }

  async createDue(): Promise<number> {
    const cutoff = this.cutoff();
    const due = { settlementId: null, succeededAt: { lt: cutoff }, merchant: { isPlatform: false } };
    const [payments, refunds] = await Promise.all([
      this.prisma.payment.groupBy({ by: ['merchantId', 'accountId', 'mode', 'currency'], where: { ...due, status: 'succeeded' } }),
      this.prisma.refund.groupBy({ by: ['merchantId', 'accountId', 'mode', 'currency'], where: { ...due, status: 'succeeded' } }),
    ]);
    const keys = new Map([...payments, ...refunds].map((k) => [keyOf(k), k]));
    let created = 0;
    for (const key of keys.values()) if (await this.settle(key, cutoff)) created++;
    return created;
  }

  /** Marks the payout email as sent before sending, so a crash never emails twice. */
  async sendPaidEmails(): Promise<void> {
    const paid = await this.prisma.settlement.findMany({ where: { status: 'paid', paidEmailAt: null }, include: { merchant: true }, take: 50 });
    for (const s of paid) {
      const { count } = await this.prisma.settlement.updateMany({ where: { id: s.id, paidEmailAt: null }, data: { paidEmailAt: this.clock.now() } });
      if (!count) continue;
      const owners = await this.prisma.merchantUser.findMany({ where: { merchantId: s.merchantId, ...OWNERS, status: 'ACTIVE' }, select: { email: true } });
      const money = (v: bigint) => formatMoney(Number(v), s.currency as Currency);
      const e = {
        legalName: s.merchant.legalName,
        reference: s.paidReference ?? '',
        gross: money(s.gross),
        refunds: money(s.refunds),
        fees: money(s.fees),
        net: money(s.net),
        bank: s.bankName && s.bankLast4 ? `${s.bankName} ••${s.bankLast4}` : 'your bank account',
        paidOn: formatDate(s.paidAt!),
      };
      for (const o of owners) await this.email.sendSettlementPaid(o.email, e).catch(() => this.log.warn(`Settlement ${s.id}: payout email to an owner failed`));
    }
  }

  /** One settlement for one key, or nothing if the net isn't positive or today's already exists. */
  private async settle(key: Key, cutoff: Date): Promise<boolean> {
    const lines = { accountId: key.accountId, mode: key.mode, currency: key.currency, status: 'succeeded' as const, settlementId: null, succeededAt: { lt: cutoff } };
    const preview = await this.totals(this.prisma, { payments: lines, refunds: lines });
    if (preview.net <= 0n) return false;

    const id = publicId('stl');
    // Read (and encrypt) the payout account first: the transaction should only claim and total.
    const bank = await this.bankFor(key, id);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.settlement.create({
          data: { id, merchantId: key.merchantId, accountId: key.accountId, mode: key.mode, currency: key.currency, cutoffDate: cutoff, gross: 0, refunds: 0, fees: 0, net: 1, paymentCount: 0, refundCount: 0, createdAt: this.clock.now() },
        });
        await tx.payment.updateMany({ where: lines, data: { settlementId: id } });
        await tx.refund.updateMany({ where: lines, data: { settlementId: id } });
        // What was actually claimed (another run may have taken some lines a moment ago).
        const t = await this.totals(tx, { payments: { settlementId: id }, refunds: { settlementId: id } });
        if (t.net <= 0n) throw new NothingToPay();
        await tx.settlement.update({ where: { id }, data: { ...t, ...bank } });
      });
      return true;
    } catch (e) {
      if (e instanceof NothingToPay) return false;
      // Today's settlement for this key exists already (another replica, or an earlier run).
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return false;
      throw e;
    }
  }

  private async totals(db: Db, where: { payments: Prisma.PaymentWhereInput; refunds: Prisma.RefundWhereInput }) {
    const [p, r] = await Promise.all([
      db.payment.aggregate({ where: where.payments, _sum: { amount: true, vendorFee: true }, _count: { _all: true } }),
      db.refund.aggregate({ where: where.refunds, _sum: { amount: true }, _count: { _all: true } }),
    ]);
    const gross = p._sum.amount ?? 0n;
    const fees = p._sum.vendorFee ?? 0n;
    const refunds = r._sum.amount ?? 0n;
    return { gross, fees, refunds, net: gross - refunds - fees, paymentCount: p._count._all, refundCount: r._count._all };
  }

  /**
   * The bank account to pay: the one linked to the merchant account, else the primary account in
   * the settlement currency, else any account in that currency, else the primary one. Copied
   * (encrypted) onto the settlement so later edits never change where an existing payout goes.
   */
  private async bankFor(key: Key, settlementId: string) {
    const [row, merchantAccount] = await Promise.all([
      this.prisma.merchantOnboarding.findUnique({ where: { merchantId: key.merchantId } }),
      this.prisma.merchantAccount.findUniqueOrThrow({ where: { id: key.accountId }, select: { bankAccountId: true } }),
    ]);
    const accounts = this.onboarding.bankAccounts(this.onboarding.drafts(row));
    const account: BankAccount | undefined =
      accounts.find((a) => a.id === merchantAccount.bankAccountId) ??
      accounts.find((a) => a.currency === key.currency && a.primary) ??
      accounts.find((a) => a.currency === key.currency) ??
      accounts.find((a) => a.primary);
    if (!account) return {};
    const number = account.accountNumber.replace(/[\s-]/g, '');
    return {
      bankSealed: this.box.seal(JSON.stringify(account), bankContext(settlementId)),
      bankName: account.bankName,
      bankHolder: account.holderName,
      bankLast4: number.slice(-4),
    };
  }
}

/** Runs SettlementJobs and payout checks in the background (off with BACKGROUND_JOBS=false; tests call them directly). */
@Injectable()
export class SettlementWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly poller: Poller;

  constructor(
    jobs: SettlementJobs,
    payouts: SettlementPayouts,
    @Inject(ENV) private readonly env: Env,
  ) {
    this.poller = new Poller(SettlementWorker.name, env.MONEY_JOBS_POLL_MS, async () => {
      await jobs.createDue();
      const more = await payouts.checkProcessing();
      // After the checks, so payouts a provider just confirmed are emailed in the same run.
      await jobs.sendPaidEmails();
      return more;
    });
  }

  onApplicationBootstrap() {
    if (this.env.BACKGROUND_JOBS) this.poller.start();
  }

  onApplicationShutdown() {
    return this.poller.stop();
  }
}
