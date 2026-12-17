import { createHmac } from 'node:crypto';
import { Prisma } from '@payvo/db';
import type { SecretBox } from '../secrets/secret-box.service.js';

/**
 * Customer PII encrypted at rest (docs/SECURITY.md, S3), in one place: the Prisma client seals
 * these fields on every write and opens them on every read, nested includes too, so services
 * work with plaintext and nothing reaches Postgres (or a backup, or a replica) in the clear.
 *
 * Lookups use a blind index: customerEmailHash, a keyed HMAC of the normalised email.
 * Filtering on an encrypted field can never match, so it throws instead of returning nothing.
 *
 * JSON columns that carry these fields (webhook event payloads embed the payment or mandate) are
 * sealed field by field at any depth, and opened the same way on read.
 */
const ENCRYPTED: Record<string, readonly string[]> = {
  Payment: ['customerEmail'],
  CheckoutSession: ['customerEmail'],
  Mandate: ['customerEmail', 'customerName'],
  AuditLog: ['ip'],
};
/** Field -> its blind-index column, kept in step on every write. */
const BLIND_INDEX: Record<string, Record<string, string>> = {
  Payment: { customerEmail: 'customerEmailHash' },
  CheckoutSession: { customerEmail: 'customerEmailHash' },
  Mandate: { customerEmail: 'customerEmailHash' },
};
/** JSON columns in which any of the encrypted field names is sealed wherever it appears. */
const ENCRYPTED_JSON: Record<string, readonly string[]> = { OutboxEvent: ['payload'] };
/** Customer fields found inside JSON (not AuditLog.ip: "ip" in a payload is not ours to seal). */
const JSON_PII_KEYS = new Set(['customerEmail', 'customerName']);

const PII_KEYS = new Set(Object.values(ENCRYPTED).flat());
/** SecretBox format: k<version>.<iv>.<tag>.<ciphertext>, base64url parts. Plaintext never matches. */
const SEALED = /^k[1-9]\.[\w-]+\.[\w-]+\.[\w-]*$/;
const context = (field: string) => `pii:${field}`;

export const normaliseEmail = (email: string) => email.trim().toLowerCase();

export class Pii {
  private readonly indexKey: Buffer;

  /** indexKey: the keyring's blind-index key (derived, independent of key rotation). */
  constructor(
    private readonly box: SecretBox,
    indexKey: Buffer,
  ) {
    this.indexKey = indexKey;
  }

  /** The blind index of an email: equal for the same address however it was typed. */
  emailHash(email: string): string {
    return createHmac('sha256', this.indexKey).update(normaliseEmail(email)).digest('hex');
  }

  seal(field: string, value: string): string {
    return SEALED.test(value) ? value : this.box.seal(value, context(field));
  }

  /** Opens a sealed value; a legacy plaintext value (written before encryption) passes through. */
  open(field: string, value: string): string {
    return SEALED.test(value) ? this.box.open(value, context(field)) : value;
  }

  /** Seals a write's data object in place, and sets each blind index from its plaintext. */
  sealData(model: string, data: Record<string, unknown>): void {
    for (const field of ENCRYPTED[model] ?? []) {
      const value = data[field];
      if (value === undefined) continue;
      if (value !== null && typeof value !== 'string') throw new Error(`${model}.${field}: write plain values only (it is encrypted)`);
      const index = BLIND_INDEX[model]?.[field];
      if (index) data[index] = value === null ? null : this.emailHash(value);
      data[field] = value === null ? null : this.seal(field, value);
    }
    for (const field of ENCRYPTED_JSON[model] ?? []) {
      if (data[field] !== undefined) data[field] = this.sealJson(data[field]);
    }
  }

  /** A copy of a JSON value with every customer field sealed, at any depth. */
  sealJson(value: unknown): unknown {
    if (Array.isArray(value)) return value.map((v) => this.sealJson(v));
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, JSON_PII_KEYS.has(k) && typeof v === 'string' ? this.seal(k, v) : this.sealJson(v)]),
    );
  }

  /** Opens every encrypted field in a result, however deeply it was included. */
  openResult<T>(result: T): T {
    if (Array.isArray(result)) {
      for (const item of result) this.openResult(item);
    } else if (result && typeof result === 'object' && Object.getPrototypeOf(result) === Object.prototype) {
      const row = result as Record<string, unknown>;
      for (const [key, value] of Object.entries(row)) {
        if (typeof value === 'string') {
          if (PII_KEYS.has(key)) row[key] = this.open(key, value);
        } else if (value && typeof value === 'object') {
          this.openResult(value);
        }
      }
    }
    return result;
  }
}

const WRITES = new Set(['create', 'createMany', 'createManyAndReturn', 'update', 'updateMany', 'updateManyAndReturn', 'upsert']);

function assertNoEncryptedFilter(model: string, where: unknown): void {
  if (!where || typeof where !== 'object') return;
  for (const [key, value] of Object.entries(where as Record<string, unknown>)) {
    if ((ENCRYPTED[model] ?? []).includes(key)) {
      throw new Error(`${model}.${key} is encrypted and can't be filtered on${BLIND_INDEX[model]?.[key] ? `: use ${BLIND_INDEX[model]![key]}` : ''}`);
    }
    if (key === 'AND' || key === 'OR' || key === 'NOT') {
      for (const part of Array.isArray(value) ? value : [value]) assertNoEncryptedFilter(model, part);
    }
  }
}

/** The Prisma extension: seal on write, refuse filters on ciphertext, open on read. */
export function piiExtension(pii: Pii) {
  return Prisma.defineExtension({
    name: 'pii-encryption',
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const a = args as { data?: unknown; create?: unknown; update?: unknown; where?: unknown };
          if (ENCRYPTED[model] || ENCRYPTED_JSON[model]) {
            assertNoEncryptedFilter(model, a.where);
            if (WRITES.has(operation)) {
              for (const data of [a.data, a.create, a.update].flatMap((d) => (Array.isArray(d) ? d : d ? [d] : []))) {
                pii.sealData(model, data as Record<string, unknown>);
              }
            }
          }
          return pii.openResult(await query(args));
        },
      },
    },
  });
}
