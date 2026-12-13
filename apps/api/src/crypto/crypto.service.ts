import { Inject, Injectable } from '@nestjs/common';
import argon2 from 'argon2';
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { OTP_LENGTH } from '@payvo/schemas';
import { ENV, type Env } from '../config/env.js';

@Injectable()
export class CryptoService {
  private dummyHash?: Promise<string>;

  constructor(@Inject(ENV) private readonly env: Env) {}

  hashPassword(password: string): Promise<string> {
    return argon2.hash(password, { type: argon2.argon2id });
  }

  async verifyPassword(hash: string, password: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, password);
    } catch {
      return false;
    }
  }

  /** Spend the same time as a real verify when the user does not exist (no user enumeration). */
  async burnPasswordVerify(password: string): Promise<void> {
    this.dummyHash ??= this.hashPassword(randomBytes(16).toString('hex'));
    await this.verifyPassword(await this.dummyHash, password);
  }

  /** URL-safe 256-bit random token (invite / reset links, session ids). */
  randomToken(): string {
    return randomBytes(32).toString('base64url');
  }

  sha256(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  sha256Bytes(value: Buffer): string {
    return createHash('sha256').update(value).digest('hex');
  }

  generateOtp(): string {
    return randomInt(0, 10 ** OTP_LENGTH).toString().padStart(OTP_LENGTH, '0');
  }

  /** Keyed hash: a 6-digit code cannot be brute-forced from a DB leak without APP_SECRET. */
  hashOtp(challengeId: string, code: string): string {
    return createHmac('sha256', this.env.APP_SECRET).update(`${challengeId}:${code}`).digest('hex');
  }

  safeEqualHex(a: string, b: string): boolean {
    const x = Buffer.from(a, 'hex');
    const y = Buffer.from(b, 'hex');
    return x.length === y.length && timingSafeEqual(x, y);
  }
}
