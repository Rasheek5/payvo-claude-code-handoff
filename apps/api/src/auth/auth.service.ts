import { Injectable } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { SETUP_TOKEN_TTL_SECONDS, type LoginBody, type Realm } from '@payvo/schemas';
import { AuditService } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { apiError } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { EmailService } from '../email/email.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SessionService } from '../session/session.service.js';
import { publicUser, UsersService, type AuthUser } from '../users/users.service.js';
import { OtpService } from './otp.service.js';

export const actorFor = (u: Pick<AuthUser, 'realm' | 'id'>) =>
  ({ type: u.realm === 'admin' ? 'ADMIN' : 'MERCHANT_USER', id: u.id }) as const;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly crypto: CryptoService,
    private readonly otp: OtpService,
    private readonly email: EmailService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  /** Step 1: email + password. On success an OTP is emailed; no session yet. */
  async login(realm: Realm, body: LoginBody, meta: RequestMeta) {
    const user = await this.users.find(realm, { email: body.email });
    let ok = false;
    if (user?.passwordHash) {
      ok = await this.crypto.verifyPassword(user.passwordHash, body.password);
    } else {
      await this.crypto.burnPasswordVerify(body.password);
    }
    if (!user || !ok || user.status !== 'ACTIVE') {
      await this.audit.record({
        actor: user ? actorFor(user) : null,
        action: 'auth.login_failed',
        entityType: user ? (realm === 'admin' ? 'AdminUser' : 'MerchantUser') : undefined,
        entityId: user?.id,
        after: { realm, reason: !user ? 'unknown_email' : !ok ? 'bad_password' : `status_${user.status}` },
        meta,
      });
      // One generic message: never reveal whether the email exists or the account state.
      throw apiError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password');
    }
    return this.otp.issue({ realm, purpose: 'LOGIN' }, user.id, user.email);
  }

  async resendLoginOtp(realm: Realm, challengeId: string) {
    const c = await this.prisma.otpChallenge.findUnique({ where: { id: challengeId } });
    const user = c && c.realm === realm ? await this.users.find(realm, { id: c.subjectId }) : null;
    if (!user) throw apiError(404, 'OTP_NOT_FOUND', 'This code is no longer valid. Sign in again.');
    return this.otp.resend(challengeId, { realm, purpose: 'LOGIN' }, user.email);
  }

  /** Step 2: email OTP. On success a session cookie is set. */
  async verifyLoginOtp(realm: Realm, challengeId: string, code: string, reply: FastifyReply, meta: RequestMeta) {
    let subjectId: string;
    try {
      subjectId = await this.otp.verify(challengeId, code, { realm, purpose: 'LOGIN' });
    } catch (err) {
      await this.audit.record({ actor: null, action: 'auth.otp_failed', after: { realm, challengeId }, meta });
      throw err;
    }
    const user = await this.users.find(realm, { id: subjectId });
    if (!user || user.status !== 'ACTIVE') throw apiError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password');

    await this.sessions.start(reply, realm, user.id, meta);
    await this.users.update(realm, user.id, { lastLoginAt: this.clock.now() });
    await this.audit.record({ actor: actorFor(user), action: 'auth.login', after: { realm }, meta });
    return { user: publicUser(user) };
  }

  /** Always succeeds from the caller's view, so it can't be used to discover accounts. */
  async forgotPassword(realm: Realm, email: string, meta: RequestMeta): Promise<void> {
    const user = await this.users.find(realm, { email });
    if (!user || user.status !== 'ACTIVE') return;
    const now = this.clock.now();
    const token = this.crypto.randomToken();
    await this.prisma.$transaction(async (tx) => {
      // Only the newest reset link works.
      await tx.setupToken.updateMany({
        where: { realm, subjectId: user.id, type: 'reset', usedAt: null, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.setupToken.create({
        data: {
          type: 'reset',
          realm,
          subjectId: user.id,
          tokenHash: this.crypto.sha256(token),
          expiresAt: new Date(now.getTime() + SETUP_TOKEN_TTL_SECONDS.reset * 1000),
        },
      });
      await this.audit.record({ actor: actorFor(user), action: 'auth.password_reset_requested', meta }, tx);
    });
    await this.email.sendPasswordReset(realm, user.email, token);
  }
}
