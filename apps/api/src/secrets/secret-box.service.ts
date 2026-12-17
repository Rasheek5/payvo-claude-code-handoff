import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { KEY_VERSION, type Keyring } from './keyring.js';

const ALG = 'aes-256-gcm';
/** Injection token for the startup keyring (it may come from KMS, so it's built asynchronously). */
export const KEYRING = Symbol('KEYRING');

/**
 * Encrypts secrets (vendor API keys, KYC data and files, customer PII) at rest with AES-256-GCM.
 * `context` is bound as additional authenticated data (e.g. "VendorCredential:<id>:secret"),
 * so a ciphertext copied to another row or field fails to decrypt.
 *
 * Text format: `<version>.<iv>.<tag>.<ciphertext>` (base64url parts), e.g. `k2.…`.
 * Bytes format: version (2 bytes, "k1"…"k9") · iv (12) · tag (16) · ciphertext.
 * New data uses the keyring's active key; any key still in the ring opens older data.
 */
@Injectable()
export class SecretBox {
  constructor(@Inject(KEYRING) private readonly keyring: Keyring) {}

  get activeVersion(): string {
    return this.keyring.active;
  }

  seal(plaintext: string, context: string): string {
    const { iv, tag, ct } = this.encrypt(Buffer.from(plaintext, 'utf8'), context);
    return [this.keyring.active, iv, tag, ct].map((p) => (typeof p === 'string' ? p : p.toString('base64url'))).join('.');
  }

  open(sealed: string, context: string): string {
    const [version, iv, tag, ct] = sealed.split('.');
    if (!version || !KEY_VERSION.test(version) || !iv || !tag || ct === undefined) throw new Error('Unsupported secret format');
    return this.decrypt(version, Buffer.from(iv, 'base64url'), Buffer.from(tag, 'base64url'), Buffer.from(ct, 'base64url'), context).toString('utf8');
  }

  sealBytes(plain: Buffer, context: string): Buffer {
    const { iv, tag, ct } = this.encrypt(plain, context);
    return Buffer.concat([Buffer.from(this.keyring.active), iv, tag, ct]);
  }

  openBytes(sealed: Buffer, context: string): Buffer {
    const version = sealed.subarray(0, 2).toString();
    if (sealed.length < 30 || !KEY_VERSION.test(version)) throw new Error('Unsupported secret format');
    return this.decrypt(version, sealed.subarray(2, 14), sealed.subarray(14, 30), sealed.subarray(30), context);
  }

  /** The key version a value was sealed with. */
  versionOf(sealed: string | Buffer): string {
    return typeof sealed === 'string' ? sealed.slice(0, sealed.indexOf('.')) : sealed.subarray(0, 2).toString();
  }

  /** Re-seals with the active key, or returns null when it already uses it (key rotation). */
  reseal(sealed: string, context: string): string | null {
    return this.versionOf(sealed) === this.keyring.active ? null : this.seal(this.open(sealed, context), context);
  }

  resealBytes(sealed: Buffer, context: string): Buffer | null {
    return this.versionOf(sealed) === this.keyring.active ? null : this.sealBytes(this.openBytes(sealed, context), context);
  }

  private encrypt(plain: Buffer, context: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv(ALG, this.keyring.key(this.keyring.active), iv);
    cipher.setAAD(Buffer.from(context));
    const ct = Buffer.concat([cipher.update(plain), cipher.final()]);
    return { iv, tag: cipher.getAuthTag(), ct };
  }

  private decrypt(version: string, iv: Buffer, tag: Buffer, ct: Buffer, context: string): Buffer {
    const decipher = createDecipheriv(ALG, this.keyring.key(version), iv);
    decipher.setAAD(Buffer.from(context));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]);
  }
}
