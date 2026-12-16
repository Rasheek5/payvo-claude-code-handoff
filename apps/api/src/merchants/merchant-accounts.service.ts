import { Injectable } from '@nestjs/common';
import { Prisma, type MerchantAccount, type PaymentMode } from '@payvo/db';
import type {
  BankAccount,
  Currency,
  MerchantAccountList,
  MerchantAccountOption,
  MerchantAccountView,
  PayoutBankOption,
  VolumeLine,
  merchantAccountCreateSchema,
  merchantAccountUpdateSchema,
} from '@payvo/schemas';
import type { z } from 'zod';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { apiError, notFound } from '../common/errors.js';
import { publicId } from '../common/ids.js';
import type { RequestMeta } from '../common/request-meta.js';
import { OnboardingData } from '../onboarding/onboarding-data.js';
import { PrismaService, type Db } from '../prisma/prisma.service.js';

type CreateInput = z.output<typeof merchantAccountCreateSchema>;
type UpdateInput = z.output<typeof merchantAccountUpdateSchema>;
const ENTITY = 'MerchantAccount';
const MAX_ACCOUNTS = 50;

/** The default account every merchant is created with (nest under `merchant.create({ data: { accounts } })`). */
export const defaultAccountData = () => ({ create: { id: publicId('acc'), name: 'Default', isDefault: true } });

/** Groups `{ mode, currency, _sum.amount }` rows into per-mode volume lines, largest first. */
export function volumeByMode(rows: { mode: PaymentMode; currency: string; _sum: { amount: bigint | null } }[]): Record<PaymentMode, VolumeLine[]> {
  const out: Record<PaymentMode, VolumeLine[]> = { live: [], test: [] };
  for (const r of rows) {
    const amount = Number(r._sum.amount ?? 0n);
    if (amount > 0) out[r.mode].push({ currency: r.currency as Currency, amount });
  }
  for (const lines of Object.values(out)) lines.sort((a, b) => b.amount - a.amount);
  return out;
}

/**
 * Merchant sub-accounts (owner decision 2026-12-13). Each has its own API keys and payments and may
 * name one of the merchant's onboarding bank accounts for its payouts. Accounts are never deleted:
 * payments and payouts keep pointing at them.
 */
@Injectable()
export class MerchantAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly onboarding: OnboardingData,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  /** Names only, default first: for the key form in the merchant panel. */
  async options(merchantId: string): Promise<MerchantAccountOption[]> {
    return this.prisma.merchantAccount.findMany({ where: { merchantId }, select: { id: true, name: true }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] });
  }

  async list(merchantId: string): Promise<MerchantAccountList> {
    await this.merchantOrThrow(merchantId);
    const [accounts, banks, keys, counts, volume] = await Promise.all([
      this.prisma.merchantAccount.findMany({ where: { merchantId }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] }),
      this.banks(merchantId),
      this.prisma.merchantApiKey.groupBy({ by: ['accountId'], where: { merchantId, revokedAt: null }, _count: { _all: true } }),
      this.prisma.payment.groupBy({ by: ['accountId', 'mode'], where: { merchantId }, _count: { _all: true } }),
      this.prisma.payment.groupBy({ by: ['accountId', 'mode', 'currency'], where: { merchantId, status: 'succeeded' }, _sum: { amount: true } }),
    ]);
    const options = banks.map(bankOption);
    const data = accounts.map((a): MerchantAccountView => {
      const paymentCount = (mode: PaymentMode) => counts.find((c) => c.accountId === a.id && c.mode === mode)?._count._all ?? 0;
      return {
        id: a.id,
        name: a.name,
        isDefault: a.isDefault,
        bank: options.find((b) => b.id === a.bankAccountId) ?? null,
        keys: { active: keys.find((k) => k.accountId === a.id)?._count._all ?? 0 },
        payments: { live: paymentCount('live'), test: paymentCount('test') },
        volume: volumeByMode(volume.filter((v) => v.accountId === a.id)),
        createdAt: a.createdAt.toISOString(),
      };
    });
    return { data, bankAccounts: options };
  }

  async create(actor: Actor, merchantId: string, input: CreateInput, meta: RequestMeta): Promise<MerchantAccountView> {
    await this.merchantOrThrow(merchantId);
    await this.assertBank(merchantId, input.bankAccountId);
    const row = await this.prisma.$transaction(async (tx) => {
      if ((await tx.merchantAccount.count({ where: { merchantId } })) >= MAX_ACCOUNTS) {
        throw apiError(409, 'LIMIT_REACHED', `A merchant can have at most ${MAX_ACCOUNTS} accounts`);
      }
      const created = await this.uniqueName(() =>
        tx.merchantAccount.create({
          data: { id: publicId('acc'), merchantId, name: input.name, bankAccountId: input.bankAccountId, createdAt: this.clock.now() },
        }),
      );
      await this.audit.record({ actor, merchantId, action: 'merchant.account_created', entityType: ENTITY, entityId: created.id, after: { merchantId, ...input }, meta }, tx);
      return created;
    });
    return this.viewOf(row);
  }

  async update(actor: Actor, merchantId: string, id: string, input: UpdateInput, meta: RequestMeta): Promise<MerchantAccountView> {
    const before = await this.accountOrThrow(merchantId, id);
    if (input.bankAccountId !== undefined) await this.assertBank(merchantId, input.bankAccountId);
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await this.uniqueName(() => tx.merchantAccount.update({ where: { id }, data: input }));
      await this.audit.record(
        { actor, merchantId, action: 'merchant.account_updated', entityType: ENTITY, entityId: id, before: { name: before.name, bankAccountId: before.bankAccountId }, after: input, meta },
        tx,
      );
      return updated;
    });
    return this.viewOf(row);
  }

  /** The account a new key acts for: the given one (must be this merchant's) or the default. */
  async resolve(db: Db, merchantId: string, accountId?: string): Promise<MerchantAccount> {
    const account = await db.merchantAccount.findFirst({ where: accountId ? { id: accountId, merchantId } : { merchantId, isDefault: true } });
    if (!account) throw apiError(400, 'VALIDATION_FAILED', 'Unknown account', { issues: [{ path: 'accountId', message: 'Choose one of this merchant’s accounts' }] });
    return account;
  }

  private async viewOf(a: MerchantAccount): Promise<MerchantAccountView> {
    return (await this.list(a.merchantId)).data.find((v) => v.id === a.id)!;
  }

  private async banks(merchantId: string): Promise<BankAccount[]> {
    const row = await this.prisma.merchantOnboarding.findUnique({ where: { merchantId } });
    return this.onboarding.bankAccounts(this.onboarding.drafts(row));
  }

  private async assertBank(merchantId: string, bankAccountId: string | null) {
    if (bankAccountId === null) return;
    if (!(await this.banks(merchantId)).some((b) => b.id === bankAccountId)) {
      throw apiError(400, 'VALIDATION_FAILED', 'Unknown bank account', { issues: [{ path: 'bankAccountId', message: 'Choose one of the merchant’s bank accounts' }] });
    }
  }

  private async uniqueName<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw apiError(409, 'NAME_TAKEN', 'An account with this name already exists', { issues: [{ path: 'name', message: 'Already in use' }] });
      }
      throw e;
    }
  }

  private async accountOrThrow(merchantId: string, id: string) {
    const account = await this.prisma.merchantAccount.findFirst({ where: { id, merchantId } });
    if (!account) throw notFound('Account');
    return account;
  }

  private async merchantOrThrow(id: string) {
    if (!(await this.prisma.merchant.findUnique({ where: { id }, select: { id: true } }))) throw notFound('Merchant');
  }
}

const bankOption = (b: BankAccount): PayoutBankOption => ({
  id: b.id,
  bankName: b.bankName,
  currency: b.currency,
  last4: b.accountNumber.replace(/[\s-]/g, '').slice(-4),
  primary: b.primary,
});
