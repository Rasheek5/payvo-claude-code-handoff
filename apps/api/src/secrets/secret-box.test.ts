import { describe, expect, it } from 'vitest';
import type { Env } from '../config/env.js';
import { SecretBox } from './secret-box.service.js';

const box = new SecretBox({ SECRETS_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64') } as Env);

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
    const other = new SecretBox({ SECRETS_ENCRYPTION_KEY: Buffer.alloc(32, 2).toString('base64') } as Env);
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
});
