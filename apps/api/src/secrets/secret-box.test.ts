import { describe, expect, it } from 'vitest';
import { Keyring } from './keyring.js';
import { SecretBox } from './secret-box.service.js';

const K1 = Buffer.alloc(32, 1);
const K2 = Buffer.alloc(32, 9);
const ring = (active: string, keys: Record<string, Buffer>) => new Keyring(active, new Map(Object.entries(keys)), 'k1');
const box = new SecretBox(ring('k1', { k1: K1 }));

describe('SecretBox', () => {
  it('round-trips and never contains the plaintext', () => {
    const sealed = box.seal('sk_test_supersecret', 'Cred:1:secret');
    expect(sealed).toMatch(/^k1\./);
    expect(sealed).not.toContain('supersecret');
    expect(box.open(sealed, 'Cred:1:secret')).toBe('sk_test_supersecret');
  });

  it('uses a fresh IV each time', () => {
    expect(box.seal('same', 'c')).not.toBe(box.seal('same', 'c'));
  });

  it('fails when moved to another row/field (AAD) or tampered with', () => {
    const sealed = box.seal('secret', 'Cred:1:secret');
    expect(() => box.open(sealed, 'Cred:2:secret')).toThrow();
    const [v, iv, tag, ct] = sealed.split('.');
    const flipped = Buffer.from(ct!, 'base64url');
    flipped[0]! ^= 1;
    expect(() => box.open([v, iv, tag, flipped.toString('base64url')].join('.'), 'Cred:1:secret')).toThrow();
  });

  it('fails with a different key', () => {
    const other = new SecretBox(ring('k1', { k1: Buffer.alloc(32, 2) }));
    expect(() => other.open(box.seal('secret', 'c'), 'c')).toThrow();
  });

  it('seals bytes bound to their context', () => {
    const bytes = Buffer.from([0x25, 0x50, 0x44, 0x46, 0, 255, 7]);
    const sealed = box.sealBytes(bytes, 'KycFile:a');
    expect(sealed.includes(bytes)).toBe(false);
    expect(box.openBytes(sealed, 'KycFile:a').equals(bytes)).toBe(true);
    expect(() => box.openBytes(sealed, 'KycFile:b')).toThrow();
    const tampered = Buffer.from(sealed);
    tampered[tampered.length - 1]! ^= 1;
    expect(() => box.openBytes(tampered, 'KycFile:a')).toThrow();
    expect(() => box.openBytes(Buffer.from('nope'), 'KycFile:a')).toThrow('Unsupported secret format');
  });

  describe('key rotation', () => {
    const rotated = new SecretBox(ring('k2', { k2: K2, k1: K1 }));

    it('seals new data with the active key and still opens data from older keys', () => {
      const old = box.seal('secret', 'c');
      expect(rotated.seal('secret', 'c')).toMatch(/^k2\./);
      expect(rotated.open(old, 'c')).toBe('secret');
      expect(rotated.openBytes(box.sealBytes(Buffer.from('pdf'), 'f'), 'f').toString()).toBe('pdf');
    });

    it('re-seals old data with the active key, and leaves current data alone', () => {
      const resealed = rotated.reseal(box.seal('secret', 'c'), 'c')!;
      expect(rotated.versionOf(resealed)).toBe('k2');
      expect(rotated.open(resealed, 'c')).toBe('secret');
      expect(rotated.reseal(resealed, 'c')).toBeNull();
      expect(rotated.versionOf(rotated.resealBytes(box.sealBytes(Buffer.from('x'), 'f'), 'f')!)).toBe('k2');
    });

    it('names the missing key when one was retired too early', () => {
      const k2Only = new SecretBox(new Keyring('k2', new Map([['k2', K2]]), 'k2'));
      expect(() => k2Only.open(box.seal('secret', 'c'), 'c')).toThrow(/sealed with key k1, which is not in SECRETS_ENCRYPTION_KEYS/);
    });
  });
});
