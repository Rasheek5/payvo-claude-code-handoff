import { describe, expect, it } from 'vitest';
import { Keyring, keyringFromEnv, loadKeyring } from './keyring.js';

const b64 = (fill: number) => Buffer.alloc(32, fill).toString('base64');
const env = (over: Record<string, string | undefined>) => ({ SECRETS_INDEX_KEY_VERSION: 'k1', SECRETS_KMS_KEY_ID: undefined, SECRETS_ENCRYPTION_KEY: undefined, SECRETS_ENCRYPTION_KEYS: undefined, ...over });

describe('keyring', () => {
  it('reads the single-key form as k1, and a versioned list with the first key active', () => {
    expect(keyringFromEnv(env({ SECRETS_ENCRYPTION_KEY: b64(1) })).active).toBe('k1');
    const ring = keyringFromEnv(env({ SECRETS_ENCRYPTION_KEYS: `k2:${b64(2)},k1:${b64(1)}` }));
    expect(ring.active).toBe('k2');
    expect(ring.versions).toEqual(['k2', 'k1']);
  });

  it('keeps the blind-index key when the active key rotates', () => {
    const before = keyringFromEnv(env({ SECRETS_ENCRYPTION_KEY: b64(1) })).indexKey();
    const after = keyringFromEnv(env({ SECRETS_ENCRYPTION_KEYS: `k2:${b64(2)},k1:${b64(1)}` })).indexKey();
    expect(after.equals(before)).toBe(true);
    expect(before.equals(Buffer.alloc(32, 1))).toBe(false); // derived, never the data key itself
  });

  it('refuses bad keys and versions', () => {
    expect(() => keyringFromEnv(env({ SECRETS_ENCRYPTION_KEY: Buffer.alloc(16).toString('base64') }))).toThrow(/32 bytes/);
    expect(() => keyringFromEnv(env({ SECRETS_ENCRYPTION_KEYS: `k10:${b64(1)}` }))).toThrow(/k1 to k9/);
    expect(() => keyringFromEnv(env({ SECRETS_ENCRYPTION_KEYS: `k2:${b64(2)}` }))).toThrow(/Blind-index key k1/);
    expect(() => new Keyring('k3', new Map([['k1', Buffer.alloc(32)]]), 'k1')).toThrow(/Active key k3/);
  });

  it('unwraps each key through KMS when SECRETS_KMS_KEY_ID is set (envelope encryption)', async () => {
    const calls: string[] = [];
    const ring = await loadKeyring(env({ SECRETS_KMS_KEY_ID: 'alias/payvo', SECRETS_ENCRYPTION_KEYS: `k2:${Buffer.from('wrapped-2').toString('base64')},k1:${Buffer.from('wrapped-1').toString('base64')}` }), async (wrapped, version) => {
      calls.push(`${version}:${wrapped.toString()}`);
      return Buffer.alloc(32, Number(version[1]));
    });
    expect(calls).toEqual(['k2:wrapped-2', 'k1:wrapped-1']);
    expect(ring.key('k2').equals(Buffer.alloc(32, 2))).toBe(true);
  });
});
