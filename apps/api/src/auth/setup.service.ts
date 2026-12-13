import { Injectable } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import type { SetupToken } from '@payvo/db';
import { SETUP_STEPS, type SetupProfileBody, type SetupStep } from '@payvo/schemas';
import { AuditService } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { apiError } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { PrismaService, type Db } from '../prisma/prisma.service.js';
import { SessionService } from '../session/session.service.js';
import { publicUser, UsersService, type AuthUser } from '../users/users.service.js';
import { actorFor } from './auth.service.js';
import { OtpService } from './otp.service.js';

/**
 * Token-driven set-up page (payvo-setup.html):
 *   admin invite    pw -> 2fa -> ok
 *   merchant invite pw -> 2fa -> profile -> ok
 *   password reset  pw -> ok
 */
@Injectable()
export class SetupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly crypto: CryptoService,
    private readonly otp: OtpService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  async describe(rawToken: string, meta: RequestMeta) {
    const { token, user } = await this.load(rawToken);
    if (token.type === 'merchant' && user.merchantId) {
      // Invited -> Email Opened, the first time the link is opened.
      const { count } = await this.prisma.merchant.updateMany({
        where: { id: user.merchantId, status: 'INVITED' },
        data: { status: 'EMAIL_OPENED' },
      });
      if (count) {
        await this.audit.record({
          actor: actorFor(user),
          action: 'merchant.email_opened',
          entityType: 'Merchant',
          entityId: user.merchantId,
          before: { status: 'INVITED' },
          after: { status: 'EMAIL_OPENED' },
          meta,
        });
      }
    }
    return {
      type: token.type,
      realm: token.realm,
      email: user.email,
      steps: SETUP_STEPS[token.type],
      currentStep: this.currentStep(token),
      expiresAt: token.expiresAt.toISOString(),
    };
  }

  async setPassword(rawToken: string, password: string, reply: FastifyReply, meta: RequestMeta) {
    const { token, user } = await this.load(rawToken);
    if (token.emailVerifiedAt) throw apiError(409, 'SETUP_STEP_ORDER', 'Password is already set for this invite.');
    const passwordHash = await this.crypto.hashPassword(password);
    const now = this.clock.now();

    if (token.type === 'reset') {
      await this.prisma.$transaction(async (tx) => {
        await this.markUsed(token, tx);
        await this.users.update(token.realm, user.id, { passwordHash }, tx);
        await this.audit.record({ actor: actorFor(user), action: 'auth.password_reset', meta }, tx);
      });
      await this.sessions.revokeAll(token.realm, user.id);
      return { next: 'ok' as const };
    }

    await this.prisma.$transaction(async (tx) => {
      await this.users.update(token.realm, user.id, { passwordHash }, tx);
      await tx.setupToken.update({ where: { id: token.id }, data: { passwordSetAt: now } });
    });
    const otp = await this.otp.issue({ realm: token.realm, purpose: 'SETUP', setupTokenId: token.id }, user.id, user.email);
    return { next: '2fa' as const, ...otp };
  }

  async resendOtp(rawToken: string, challengeId: string) {
    const { token, user } = await this.load(rawToken);
    return this.otp.resend(challengeId, { realm: token.realm, purpose: 'SETUP', setupTokenId: token.id }, user.email);
  }

  async verifyOtp(rawToken: string, challengeId: string, code: string, reply: FastifyReply, meta: RequestMeta) {
    const { token, user } = await this.load(rawToken);
    if (token.type === 'reset' || !token.passwordSetAt) throw apiError(409, 'SETUP_STEP_ORDER', 'Set a password first.');
    await this.otp.verify(challengeId, code, { realm: token.realm, purpose: 'SETUP', setupTokenId: token.id });
    const now = this.clock.now();

    if (token.type === 'merchant') {
      await this.prisma.$transaction(async (tx) => {
        await tx.setupToken.update({ where: { id: token.id }, data: { emailVerifiedAt: now } });
        await this.users.update('merchant', user.id, { emailVerifiedAt: now }, tx);
      });
      return { next: 'profile' as const };
    }

    await this.prisma.$transaction(async (tx) => {
      await this.markUsed(token, tx, { emailVerifiedAt: now });
      await this.users.update('admin', user.id, { emailVerifiedAt: now, status: 'ACTIVE', lastLoginAt: now }, tx);
      await this.audit.record(
        { actor: actorFor(user), action: 'admin.setup_completed', entityType: 'AdminUser', entityId: user.id, after: { status: 'ACTIVE' }, meta },
        tx,
      );
    });
    await this.sessions.start(reply, 'admin', user.id, meta);
    return { next: 'ok' as const, user: publicUser({ ...user, status: 'ACTIVE' }) };
  }

  async saveProfile(rawToken: string, body: SetupProfileBody, reply: FastifyReply, meta: RequestMeta) {
    const { token, user } = await this.load(rawToken);
    if (token.type !== 'merchant' || !token.emailVerifiedAt) {
      throw apiError(409, 'SETUP_STEP_ORDER', 'Verify your email first.');
    }
    const now = this.clock.now();
    await this.prisma.$transaction(async (tx) => {
      await this.markUsed(token, tx);
      await this.users.update(
        'merchant',
        user.id,
        { fullName: body.fullName, jobTitle: body.jobTitle ?? null, phone: body.phone ?? null, status: 'ACTIVE', lastLoginAt: now },
        tx,
      );
      await this.audit.record(
        { actor: actorFor(user), action: 'merchant_user.setup_completed', entityType: 'MerchantUser', entityId: user.id, after: { status: 'ACTIVE' }, meta },
        tx,
      );
    });
    await this.sessions.start(reply, 'merchant', user.id, meta);
    return { next: 'ok' as const, user: publicUser({ ...user, fullName: body.fullName, status: 'ACTIVE' }) };
  }

  private currentStep(t: SetupToken): SetupStep {
    if (!t.passwordSetAt) return 'pw';
    if (!t.emailVerifiedAt) return '2fa';
    return 'profile';
  }

  private async load(rawToken: string): Promise<{ token: SetupToken; user: AuthUser }> {
    const token =
      rawToken.length <= 128 ? await this.prisma.setupToken.findUnique({ where: { tokenHash: this.crypto.sha256(rawToken) } }) : null;
    if (!token) throw apiError(404, 'TOKEN_INVALID', 'This link is not valid.');
    if (token.usedAt || token.revokedAt) throw apiError(410, 'TOKEN_USED', 'This link has already been used.');
    if (token.expiresAt <= this.clock.now()) throw apiError(410, 'TOKEN_EXPIRED', 'This link has expired.');
    const user = await this.users.find(token.realm, { id: token.subjectId });
    const expected = token.type === 'reset' ? 'ACTIVE' : 'INVITED';
    if (!user || user.status !== expected) throw apiError(410, 'TOKEN_USED', 'This link is no longer valid.');
    return { token, user };
  }

  /** Single-use: the conditional update fails if a parallel request already used the token. */
  private async markUsed(token: SetupToken, tx: Db, extra: { emailVerifiedAt?: Date } = {}) {
    const { count } = await tx.setupToken.updateMany({
      where: { id: token.id, usedAt: null, revokedAt: null },
      data: { usedAt: this.clock.now(), ...extra },
    });
    if (count !== 1) throw apiError(410, 'TOKEN_USED', 'This link has already been used.');
  }
}
