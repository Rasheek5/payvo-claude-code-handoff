import { Injectable } from '@nestjs/common';
import type { BankAccount, SettlementView } from '@payvo/schemas';
import { AuditService, SYSTEM, type Actor } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { apiError, notFound } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import type { PayoutSendResult, PayoutStatus } from '../payouts/adapters/payout-adapter.js';
import { PayoutProvidersService, type OpenProvider } from '../payouts/payout-providers.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SecretBox } from '../secrets/secret-box.service.js';
import { SettlementTransitions } from './settlement-transitions.js';
import { SETTLEMENT_INCLUDE, bankContext, toSettlementView, type SettlementRow } from './settlement-views.js';

/** Settlements waiting at a provider are re-checked at most this often, a batch at a time. */
const CHECK_INTERVAL_MS = 5 * 60_000;
const CHECK_BATCH = 25;

export type PayoutWebhookResult = 'applied' | 'no_change' | 'unknown_payout' | 'unhandled_type';

/**
 * Sending settlements through payout providers (owner decision 2026-12-13: Finance chooses the
 * provider; the default per currency is only preselected). A send moves the settlement to
 * `processing`; the provider's webhook or the background check then makes it paid or failed.
 *
 * Money safety: every send of one settlement attempt uses the same idempotency key, and a call
 * whose outcome is unknown (timeout, 5xx) stays `processing` and is re-sent with that key until
 * the provider answers. Only a call the provider certainly refused returns to Finance.
 */
@Injectable()
export class SettlementPayouts {
  constructor(
    private readonly prisma: PrismaService,
    private readonly providers: PayoutProvidersService,
    private readonly transitions: SettlementTransitions,
    private readonly audit: AuditService,
    private readonly box: SecretBox,
    private readonly clock: Clock,
  ) {}

  async send(id: string, providerId: string, actor: Actor, meta: RequestMeta): Promise<SettlementView> {
    const s = await this.find(id);
    if (s.status !== 'pending' && s.status !== 'failed') throw apiError(409, 'INVALID_STATE', s.status === 'paid' ? 'This settlement is already paid' : 'This settlement is already being sent');
    if (!s.bankSealed) throw apiError(409, 'INVALID_STATE', 'This merchant had no bank account on file when the settlement was made');
    const provider = await this.providers.usable(providerId, s.mode, s.currency);

    const sentAt = this.clock.now();
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.settlement.updateMany({
        where: { id, status: s.status },
        data: { status: 'processing', payoutProviderId: providerId, payoutReference: null, sentAt, sentById: actor.id ?? null, payoutCheckedAt: sentAt, failedAt: null, failureReason: null },
      });
      if (count === 0) throw apiError(409, 'INVALID_STATE', 'This settlement changed meanwhile; reload and try again');
      await this.audit.record({ actor, merchantId: s.merchantId, action: 'settlement.sent', entityType: 'Settlement', entityId: id, before: { status: s.status }, after: { provider: provider.row.name }, meta }, tx);
    });

    const result = await this.dispatch({ ...s, sentAt }, provider);
    if (result.kind === 'not_sent') {
      // Certainly not created at the provider: put it back as it was so Finance can choose again.
      await this.prisma.settlement.updateMany({
        where: { id, status: 'processing', sentAt },
        data: { status: s.status, payoutProviderId: s.payoutProviderId, payoutReference: s.payoutReference, sentAt: s.sentAt, sentById: s.sentById, failedAt: s.failedAt, failureReason: s.failureReason },
      });
      throw apiError(503, 'PROCESSOR_UNAVAILABLE', `${provider.row.name} didn't accept the payout: ${result.error}`);
    }
    await this.applySend(id, sentAt, provider, result);
    return toSettlementView(await this.find(id));
  }

  /**
   * Background: re-sends payouts whose first call had no answer and asks providers about the
   * ones in flight. Webhooks usually get there first. Returns true if a batch was full.
   */
  async checkProcessing(): Promise<boolean> {
    const now = this.clock.now();
    const due = await this.prisma.settlement.findMany({
      where: { status: 'processing', OR: [{ payoutCheckedAt: null }, { payoutCheckedAt: { lt: new Date(now.getTime() - CHECK_INTERVAL_MS) } }] },
      include: { ...SETTLEMENT_INCLUDE, payoutProvider: true },
      orderBy: { payoutCheckedAt: { sort: 'asc', nulls: 'first' } },
      take: CHECK_BATCH,
    });
    for (const s of due) {
      if (!s.payoutProvider || !s.sentAt) continue;
      await this.prisma.settlement.update({ where: { id: s.id }, data: { payoutCheckedAt: now } });
      const provider = this.providers.open(s.payoutProvider);
      if (!s.payoutReference) {
        const result = await this.dispatch({ ...s, sentAt: s.sentAt }, provider);
        // Still refused outright: keep trying with the same key; the provider may be down for a while.
        if (result.kind !== 'not_sent') await this.applySend(s.id, s.sentAt, provider, result);
        continue;
      }
      const r = await provider.adapter.getStatus(provider.credentials, s.payoutReference);
      if (r.ok) await this.applyStatus(s.id, s.payoutReference, r);
    }
    return due.length === CHECK_BATCH;
  }

  /** POST /webhooks/payouts/:providerId, authenticated by the provider's signature over the raw body. */
  async webhook(providerId: string, rawBody: string, headers: Record<string, string | undefined>): Promise<PayoutWebhookResult> {
    const row = await this.providers.find(providerId);
    const { adapter } = this.providers.open(row);
    const secret = this.providers.webhookSecret(row);
    if (!secret || !adapter.verifyWebhookSignature(rawBody, headers, secret)) throw apiError(400, 'WEBHOOK_SIGNATURE_INVALID', 'Signature verification failed');
    const event = adapter.parseWebhook(rawBody);
    if (!event) return 'unhandled_type';
    const s = await this.prisma.settlement.findUnique({ where: { payoutProviderId_payoutReference: { payoutProviderId: providerId, payoutReference: event.reference } } });
    if (!s) return 'unknown_payout';
    // Replays and out-of-order events are harmless: only a processing settlement moves.
    return (await this.applyStatus(s.id, event.reference, event.status)) ? 'applied' : 'no_change';
  }

  private dispatch(s: SettlementRow & { sentAt: Date }, provider: OpenProvider): Promise<PayoutSendResult> {
    const bank = JSON.parse(this.box.open(s.bankSealed!, bankContext(s.id))) as BankAccount;
    return provider.adapter.send(provider.credentials, {
      settlementId: s.id,
      idempotencyKey: `${s.id}.${s.sentAt.getTime()}`,
      amount: Number(s.net),
      currency: s.currency as SettlementView['currency'],
      bank,
      narration: `Payvo payout ${s.cutoffDate.toISOString().slice(0, 10)}`,
    });
  }

  /** Records the provider's answer to a send of the attempt started at `sentAt`. */
  private async applySend(id: string, sentAt: Date, provider: OpenProvider, result: Exclude<PayoutSendResult, { kind: 'not_sent' }>) {
    if (result.kind === 'unknown') return; // Re-sent with the same key by checkProcessing.
    if (result.kind === 'rejected') {
      await this.prisma.$transaction((tx) =>
        this.transitions.failed(tx, id, ['processing'], { failedAt: this.clock.now(), reason: `${provider.row.name}: ${result.error}` }, { actor: SYSTEM }),
      );
      return;
    }
    const { count } = await this.prisma.settlement.updateMany({ where: { id, status: 'processing', sentAt, payoutReference: null }, data: { payoutReference: result.reference } });
    if (count) await this.applyStatus(id, result.reference, result);
  }

  /** Moves a processing settlement to paid or failed. False if nothing changed. */
  private async applyStatus(id: string, reference: string, status: PayoutStatus): Promise<boolean> {
    if (status.state === 'processing') return false;
    const now = this.clock.now();
    return this.prisma.$transaction(async (tx) => {
      // Only the attempt this reference belongs to may settle it.
      const current = await tx.settlement.findFirst({ where: { id, status: 'processing', payoutReference: reference }, select: { payoutProvider: { select: { name: true } } } });
      if (!current) return false;
      if (status.state === 'paid') {
        return this.transitions.paid(tx, id, ['processing'], { paidAt: now, reference: status.bankReference ?? reference, paidById: null }, { actor: SYSTEM });
      }
      const reason = `${current.payoutProvider?.name ?? 'Provider'}: ${status.failureReason ?? 'the transfer failed'}`;
      return this.transitions.failed(tx, id, ['processing'], { failedAt: now, reason }, { actor: SYSTEM });
    });
  }

  private async find(id: string) {
    const s = await this.prisma.settlement.findUnique({ where: { id }, include: SETTLEMENT_INCLUDE });
    if (!s) throw notFound('Settlement');
    return s;
  }
}
