import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ENV, type Env } from '../config/env.js';

const ALG = 'aes-256-gcm';
/** Key version written into every ciphertext so the key can be rotated later (re-encrypt + new version). */
const KEY_VERSION = 'k1';

/**
 * Encrypts small secrets (vendor API keys) at rest with AES-256-GCM.
 * `context` is bound as additional authenticated data (e.g. "VendorCredential:<id>:secret"),
 * so a ciphertext copied to another row or field fails to decrypt.
 * Format: `k1.<iv>.<tag>.<ciphertext>` (base64url parts).
 */
@Injectable()
export class SecretBox {
  private readonly key: Buffer;

  constructor(@Inject(ENV) env: Env) {
    this.key = Buffer.from(env.SECRETS_ENCRYPTION_KEY, 'base64');
  }

  seal(plaintext: string, context: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv(ALG, this.key, iv);
    cipher.setAAD(Buffer.from(context));
    const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return [KEY_VERSION, iv, cipher.getAuthTag(), ct].map((p) => (typeof p === 'string' ? p : p.toString('base64url'))).join('.');
  }

  open(sealed: string, context: string): string {
    const [version, iv, tag, ct] = sealed.split('.');
    if (version !== KEY_VERSION || !iv || !tag || ct === undefined) throw new Error('Unsupported secret format');
    const decipher = createDecipheriv(ALG, this.key, Buffer.from(iv, 'base64url'));
    decipher.setAAD(Buffer.from(context));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(ct, 'base64url')), decipher.final()]).toString('utf8');
  }
}
