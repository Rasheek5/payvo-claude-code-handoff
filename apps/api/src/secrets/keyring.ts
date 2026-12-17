import { hkdfSync } from 'node:crypto';
import type { Env } from '../config/env.js';

/**
 * Data-encryption keys (docs/SECURITY.md, S5). Every ciphertext names the key version that
 * sealed it (`k1.…`), so keys rotate without a big-bang re-encryption:
 *
 *   SECRETS_ENCRYPTION_KEYS="k2:<key>,k1:<key>"   first = active (new writes); the rest decrypt only
 *   SECRETS_ENCRYPTION_KEY="<key>"                 the single-key form, read as k1
 *
 * With SECRETS_KMS_KEY_ID set, each <key> is not the key itself but its ciphertext under that
 * KMS key (envelope encryption): the plaintext keys exist only in this process's memory, and
 * revoking the API's KMS access makes a stolen env file useless. `keys:new` makes one.
 *
 * The blind-index key (customer email lookups) is derived from SECRETS_INDEX_KEY_VERSION, k1 by
 * default, and is independent of which key is active, so rotating keys keeps lookups working.
 */
export const KEY_VERSION = /^k[1-9]$/;
const KEY_BYTES = 32;

/** Unwraps a KMS-encrypted key. Injected so tests need no AWS. */
export type KeyUnwrapper = (wrapped: Buffer, version: string) => Promise<Buffer>;

export class Keyring {
  constructor(
    readonly active: string,
    private readonly keys: ReadonlyMap<string, Buffer>,
    private readonly indexVersion: string,
  ) {
    for (const [version, key] of keys) {
      if (!KEY_VERSION.test(version)) throw new Error(`Key version "${version}" must be k1 to k9`);
      if (key.length !== KEY_BYTES) throw new Error(`Key ${version} must be ${KEY_BYTES} bytes (got ${key.length})`);
    }
    if (!keys.has(active)) throw new Error(`Active key ${active} is not in the keyring`);
    if (!keys.has(indexVersion)) throw new Error(`Blind-index key ${indexVersion} is not in the keyring (SECRETS_INDEX_KEY_VERSION)`);
  }

  get versions(): string[] {
    return [...this.keys.keys()];
  }

  key(version: string): Buffer {
    const key = this.keys.get(version);
    if (!key) throw new Error(`Data was sealed with key ${version}, which is not in SECRETS_ENCRYPTION_KEYS`);
    return key;
  }

  /** Its own key for hashing, derived so there is no extra secret to keep. */
  indexKey(): Buffer {
    return Buffer.from(hkdfSync('sha256', this.key(this.indexVersion), Buffer.alloc(0), 'payvo:blind-index:v1', KEY_BYTES));
  }
}

/** "k2:abc,k1:def" -> [["k2","abc"],["k1","def"]]; the single-key form is k1. */
export function keySpecs(env: Pick<Env, 'SECRETS_ENCRYPTION_KEYS' | 'SECRETS_ENCRYPTION_KEY'>): [string, string][] {
  if (env.SECRETS_ENCRYPTION_KEYS) {
    return env.SECRETS_ENCRYPTION_KEYS.split(',').map((part) => {
      const i = part.indexOf(':');
      if (i < 0) throw new Error('SECRETS_ENCRYPTION_KEYS entries look like k2:<base64 key>');
      return [part.slice(0, i).trim(), part.slice(i + 1).trim()];
    });
  }
  if (env.SECRETS_ENCRYPTION_KEY) return [['k1', env.SECRETS_ENCRYPTION_KEY]];
  throw new Error('Set SECRETS_ENCRYPTION_KEYS (or SECRETS_ENCRYPTION_KEY)');
}

type KeyringEnv = Pick<Env, 'SECRETS_ENCRYPTION_KEYS' | 'SECRETS_ENCRYPTION_KEY' | 'SECRETS_KMS_KEY_ID' | 'SECRETS_INDEX_KEY_VERSION'>;

/** Plain keys from the environment (no KMS). */
export function keyringFromEnv(env: KeyringEnv): Keyring {
  const specs = keySpecs(env);
  return new Keyring(specs[0]![0], new Map(specs.map(([v, k]) => [v, Buffer.from(k, 'base64')])), env.SECRETS_INDEX_KEY_VERSION);
}

/** The keyring at startup: unwrapped through KMS when SECRETS_KMS_KEY_ID is set. */
export async function loadKeyring(env: KeyringEnv, unwrap?: KeyUnwrapper): Promise<Keyring> {
  if (!env.SECRETS_KMS_KEY_ID) return keyringFromEnv(env);
  const kmsUnwrap = unwrap ?? (await kmsUnwrapper(env.SECRETS_KMS_KEY_ID));
  const specs = keySpecs(env);
  const keys = new Map<string, Buffer>();
  for (const [version, wrapped] of specs) keys.set(version, await kmsUnwrap(Buffer.from(wrapped, 'base64'), version));
  return new Keyring(specs[0]![0], keys, env.SECRETS_INDEX_KEY_VERSION);
}

/** What a wrapped key is bound to in KMS: it can't be unwrapped for another purpose or version. */
export const kmsContext = (version: string) => ({ app: 'payvo', purpose: 'data-encryption-key', version });

async function kmsUnwrapper(keyId: string): Promise<KeyUnwrapper> {
  const { KMSClient, DecryptCommand } = await import('@aws-sdk/client-kms');
  const kms = new KMSClient({});
  return async (wrapped, version) => {
    const out = await kms.send(new DecryptCommand({ CiphertextBlob: wrapped, KeyId: keyId, EncryptionContext: kmsContext(version) }));
    if (!out.Plaintext) throw new Error(`KMS returned no key for ${version}`);
    return Buffer.from(out.Plaintext);
  };
}
