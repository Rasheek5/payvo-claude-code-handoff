import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { OtpPurpose } from '@payvo/db';
import {
  OTP_MAX_ATTEMPTS,
  OTP_MAX_SENDS,
  OTP_RESEND_COOLDOWN_SECONDS,
  OTP_TTL_SECONDS,
  type Realm,
} from '@payvo/schemas';
import { Clock } from '../common/clock.js';
import { apiError } from '../common/errors.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { EmailService } from '../email/email.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SecurityAlerts } from '../security/security-alerts.service.js';

export interface OtpScope {
  realm: Realm;
  purpose: OtpPurpose;
  /** Required for SETUP challenges: binds the code to one invite. */
  setupTokenId?: string;
}

export interface OtpIssued {
  challengeId: string;
  expiresInSeconds: number;
  resendInSeconds: number;
}

/** Email OTP — the only 2FA method (CLAUDE.md): 6 digits, 10 min expiry, 30 s resend cooldown. */
@Injectable()
export class OtpService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly email: EmailService,
    private readonly clock: Clock,
    private readonly alerts: SecurityAlerts,
  ) {}

  async issue(scope: OtpScope, subjectId: string, to: string): Promise<OtpIssued> {
    const now = this.clock.now();
    const id = randomUUID();
    const code = this.crypto.generateOtp();
    // Any older open challenge for the same subject+purpose is closed, so only the newest code works.
    await this.prisma.otpChallenge.updateMany({
      where: { realm: scope.realm, subjectId, purpose: scope.purpose, consumedAt: null },
      data: { consumedAt: now },
    });
    await this.prisma.otpChallenge.create({
      data: {
        id,
        realm: scope.realm,
        subjectId,
        purpose: scope.purpose,
        setupTokenId: scope.setupTokenId,
        codeHash: this.crypto.hashOtp(id, code),
        expiresAt: new Date(now.getTime() + OTP_TTL_SECONDS * 1000),
        lastSentAt: now,
      },
    });
    await this.send(scope, to, code);
    return { challengeId: id, expiresInSeconds: OTP_TTL_SECONDS, resendInSeconds: OTP_RESEND_COOLDOWN_SECONDS };
  }

  async resend(challengeId: string, scope: OtpScope, to: string): Promise<OtpIssued> {
    const now = this.clock.now();
    const c = await this.findOpen(challengeId, scope);
    const wait = Math.ceil((c.lastSentAt.getTime() + OTP_RESEND_COOLDOWN_SECONDS * 1000 - now.getTime()) / 1000);
    if (wait > 0) {
      throw apiError(429, 'OTP_RESEND_COOLDOWN', `You can request a new code in ${wait} s`, { retryAfterSeconds: wait });
    }
    if (c.sendCount >= OTP_MAX_SENDS) {
      throw apiError(429, 'OTP_RESEND_LIMIT', 'Too many codes requested. Start again.');
    }
    const code = this.crypto.generateOtp();
    // Conditional update: two concurrent resends cannot both pass the cooldown.
    const { count } = await this.prisma.otpChallenge.updateMany({
      where: { id: c.id, lastSentAt: c.lastSentAt, consumedAt: null },
      data: {
        codeHash: this.crypto.hashOtp(c.id, code),
        expiresAt: new Date(now.getTime() + OTP_TTL_SECONDS * 1000),
        lastSentAt: now,
        sendCount: { increment: 1 },
        attempts: 0,
      },
    });
    if (count !== 1) throw apiError(429, 'OTP_RESEND_COOLDOWN', 'A code was just sent', { retryAfterSeconds: OTP_RESEND_COOLDOWN_SECONDS });
    await this.send(scope, to, code);
    return { challengeId: c.id, expiresInSeconds: OTP_TTL_SECONDS, resendInSeconds: OTP_RESEND_COOLDOWN_SECONDS };
  }

  /** Verifies and consumes the challenge. Returns the subject id. */
  async verify(challengeId: string, code: string, scope: OtpScope): Promise<string> {
    const now = this.clock.now();
    const c = await this.findOpen(challengeId, scope);
    if (c.expiresAt <= now) throw apiError(410, 'OTP_EXPIRED', 'This code has expired. Request a new one.');

    // Count the attempt atomically before comparing, so parallel guesses cannot exceed the limit.
    const { count } = await this.prisma.otpChallenge.updateMany({
      where: { id: c.id, consumedAt: null, attempts: { lt: OTP_MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    });
    if (count !== 1) {
      await this.alerts.raise('code_locked', { subject: c.id, entityType: c.realm === 'admin' ? 'AdminUser' : 'MerchantUser', entityId: c.subjectId, facts: { realm: c.realm, purpose: c.purpose } });
      throw apiError(429, 'OTP_LOCKED', 'Too many incorrect attempts. Request a new code.');
    }

    if (!this.crypto.safeEqualHex(c.codeHash, this.crypto.hashOtp(c.id, code))) {
      const remaining = Math.max(0, OTP_MAX_ATTEMPTS - (c.attempts + 1));
      throw apiError(400, 'OTP_INVALID', 'Incorrect code', { attemptsRemaining: remaining });
    }
    const consumed = await this.prisma.otpChallenge.updateMany({
      where: { id: c.id, consumedAt: null },
      data: { consumedAt: now },
    });
    if (consumed.count !== 1) throw apiError(404, 'OTP_NOT_FOUND', 'This code is no longer valid.');
    return c.subjectId;
  }

  private send(scope: OtpScope, to: string, code: string) {
    return scope.purpose === 'STEP_UP' ? this.email.sendStepUpCode(to, code) : this.email.sendOtp(to, code);
  }

  private async findOpen(challengeId: string, scope: OtpScope) {
    const c = await this.prisma.otpChallenge.findUnique({ where: { id: challengeId } });
    if (
      !c ||
      c.consumedAt ||
      c.realm !== scope.realm ||
      c.purpose !== scope.purpose ||
      (scope.setupTokenId !== undefined && c.setupTokenId !== scope.setupTokenId)
    ) {
      throw apiError(404, 'OTP_NOT_FOUND', 'This code is no longer valid. Request a new one.');
    }
    return c;
  }
}
