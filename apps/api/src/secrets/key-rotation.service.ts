import { Injectable } from '@nestjs/common';
import { kycFileContext } from '../onboarding/kyc-files.service.js';
import { onboardingContext } from '../onboarding/onboarding-data.js';
import { profileChangeContext } from '../merchant-profile/profile.service.js';
import { clientSecretContext } from '../payments/payment-processor.js';
import { credentialsContext, webhookContext } from '../payouts/payout-providers.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { bankContext } from '../settlements/settlement-views.js';
import { FileStorage } from '../storage/file-storage.js';
import { credentialSecretContext } from '../vendors/vendor-secrets.service.js';
import { endpointSecretContext } from '../webhooks/webhook-endpoints.service.js';
import { SecretBox } from './secret-box.service.js';

/** Every encrypted column, with the context it was sealed under. Add new ones here. */
const SEALED_COLUMNS: { table: string; column: string; id: string; context: (id: string) => string }[] = [
  { table: 'VendorCredential', column: 'encryptedSecret', id: 'id', context: (id) => credentialSecretContext(id, 'secret') },
  { table: 'VendorCredential', column: 'encryptedWebhookSecret', id: 'id', context: (id) => credentialSecretContext(id, 'webhookSecret') },
  { table: 'Payment', column: 'encryptedClientSecret', id: 'id', context: clientSecretContext },
  { table: 'WebhookEndpoint', column: 'encryptedSecret', id: 'id', context: endpointSecretContext },
  { table: 'PayoutProvider', column: 'credentialsSealed', id: 'id', context: credentialsContext },
  { table: 'PayoutProvider', column: 'webhookSecretSealed', id: 'id', context: webhookContext },
  { table: 'Settlement', column: 'bankSealed', id: 'id', context: bankContext },
  { table: 'ProfileChange', column: 'dataSealed', id: 'id', context: profileChangeContext },
  { table: 'MerchantOnboarding', column: 'directorsSealed', id: 'merchantId', context: (id) => onboardingContext(id, 'directors') },
  { table: 'MerchantOnboarding', column: 'bankSealed', id: 'merchantId', context: (id) => onboardingContext(id, 'bank') },
];

/**
 * Customer PII, sealed by the Prisma extension (prisma/pii.ts): rewritten through it, which also
 * fills a missing blind index. `pending` is SQL for "needs rewriting" ($1 = active key pattern).
 */
const PII_TABLES = [
  { table: 'Payment', delegate: 'payment', columns: ['customerEmail'], indexed: true },
  { table: 'CheckoutSession', delegate: 'checkoutSession', columns: ['customerEmail'], indexed: true },
  { table: 'Mandate', delegate: 'mandate', columns: ['customerEmail', 'customerName'], indexed: true },
  { table: 'OutboxEvent', delegate: 'outboxEvent', columns: ['payload'], indexed: false },
] as const;

function piiPending(t: (typeof PII_TABLES)[number]): string {
  if (t.table === 'OutboxEvent') {
    // A customer field in the JSON whose value is not sealed with the active key.
    return `"payload"::text ~ ('"(customerEmail|customerName)": "(?!' || $1 || ')')`;
  }
  const stale = t.columns.map((c) => `("${c}" IS NOT NULL AND "${c}" !~ ('^' || $1))`);
  if (t.indexed) stale.push(`("customerEmail" IS NOT NULL AND "customerEmailHash" IS NULL)`);
  return stale.join(' OR ');
}

const BATCH = 500;

export interface RotationReport {
  /** Values re-sealed with the active key (or encrypted for the first time), per table.column. */
  resealed: Record<string, number>;
  /** Audit-log IPs under older keys: audit rows are immutable, so keep those keys to read them. */
  auditLogOnOlderKeys: number;
}

/**
 * Brings all data to the active key (docs/SECURITY.md, S5): run after adding a new key to the
 * front of SECRETS_ENCRYPTION_KEYS. Also encrypts customer PII stored before encryption at rest.
 * Re-runnable and resumable: values already on the active key are skipped. Once it reports
 * nothing left, an old key can leave the ring (unless audit-log IPs still need it).
 */
@Injectable()
export class KeyRotation {
  constructor(
    private readonly prisma: PrismaService,
    private readonly box: SecretBox,
    private readonly storage: FileStorage,
  ) {}

  async run(): Promise<RotationReport> {
    const resealed: Record<string, number> = {};
    const notActive = `'^${this.box.activeVersion}\\.'`;
    const pending = (table: string, id: string, columns: readonly string[]) =>
      this.prisma.$queryRawUnsafe<Record<string, string | null>[]>(
        `SELECT "${id}" AS id, ${columns.map((c) => `"${c}"`).join(', ')} FROM "${table}"
         WHERE ${columns.map((c) => `("${c}" IS NOT NULL AND "${c}" !~ ${notActive})`).join(' OR ')} LIMIT ${BATCH}`,
      );

    for (const col of SEALED_COLUMNS) {
      const key = `${col.table}.${col.column}`;
      for (let rows = await pending(col.table, col.id, [col.column]); rows.length; rows = await pending(col.table, col.id, [col.column])) {
        for (const row of rows) {
          const next = this.box.reseal(row[col.column]!, col.context(row.id!));
          if (next) await this.prisma.$executeRawUnsafe(`UPDATE "${col.table}" SET "${col.column}" = $1 WHERE "${col.id}" = $2`, next, row.id);
        }
        resealed[key] = (resealed[key] ?? 0) + rows.length;
      }
    }

    for (const t of PII_TABLES) {
      const key = `${t.table}.${t.columns.join('+')}`;
      const model = this.prisma[t.delegate] as unknown as {
        findUniqueOrThrow(a: object): Promise<Record<string, unknown>>;
        update(a: object): Promise<unknown>;
      };
      const select = Object.fromEntries(t.columns.map((c) => [c, true]));
      const page = () =>
        this.prisma.$queryRawUnsafe<{ id: string }[]>(`SELECT "id" FROM "${t.table}" WHERE ${piiPending(t)} LIMIT ${BATCH}`, `${this.box.activeVersion}\\.`);
      for (let rows = await page(); rows.length; rows = await page()) {
        for (const { id } of rows) {
          // Read opens (any key, or legacy plaintext); write seals with the active key and sets the blind index.
          await model.update({ where: { id }, data: await model.findUniqueOrThrow({ where: { id }, select }) });
        }
        resealed[key] = (resealed[key] ?? 0) + rows.length;
      }
    }

    let files = 0;
    for (let cursor: string | undefined; ; ) {
      const page = await this.prisma.kycFile.findMany({ select: { id: true, storageKey: true }, orderBy: { id: 'asc' }, take: BATCH, ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}) });
      for (const f of page) {
        const sealed = await this.storage.get(f.storageKey);
        const next = sealed && this.box.resealBytes(sealed, kycFileContext(f.id));
        if (next) {
          await this.storage.put(f.storageKey, next);
          files++;
        }
      }
      if (page.length < BATCH) break;
      cursor = page.at(-1)!.id;
    }
    if (files) resealed['KycFile (storage)'] = files;

    const [{ count }] = await this.prisma.$queryRawUnsafe<{ count: bigint }[]>(
      `SELECT count(*) AS count FROM "AuditLog" WHERE "ip" ~ '^k[1-9]\\.' AND "ip" !~ ${notActive}`,
    );
    return { resealed, auditLogOnOlderKeys: Number(count) };
  }
}
