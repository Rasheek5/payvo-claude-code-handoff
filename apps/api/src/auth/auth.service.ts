import { Injectable } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import type { LoginBody, Realm } from '@payvo/schemas';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { apiError } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { EmailService } from '../email/email.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SessionService } from '../session/session.service.js';
import { publicUser, UsersService, type AuthUser } from '../users/users.service.js';
import { OtpService } from './otp.service.js';
import { SetupTokenService } from './setup-token.service.js';
import { SecurityAlerts } from '../security/security-alerts.service.js';

/** The signed-in merchant user's merchant id (403 for anyone else). */
export function merchantOf(user: Pick<AuthUser, 'merchantId'>): string {
  if (!user.merchantId) throw apiError(403, 'FORBIDDEN', 'Not a merchant user');
  return user.merchantId;
}

/** The audit actor for a signed-in user. A merchant user's entries go to their merchant's Audit Log. */
export const actorFor = (u: Pick<AuthUser, 'realm' | 'id' | 'merchantId'>): Actor =>
  u.realm === 'admin' ? { type: 'ADMIN', id: u.id } : { type: 'MERCHANT_USER', id: u.id, merchantId: u.merchantId };

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly crypto: CryptoService,
    private readonly otp: OtpService,
    private readonly setupTokens: SetupTokenService,
    private readonly email: EmailService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    private readonly alerts: SecurityAlerts,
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
      const facts = { realm, account: body.email, ip: meta.ip ?? null };
      const merchantId = user?.merchantId ?? null;
      await this.alerts.count('login_failures', { subject: `${realm}:${body.email.toLowerCase()}`, merchantId, entityType: user ? (realm === 'admin' ? 'AdminUser' : 'MerchantUser') : undefined, entityId: user?.id, facts });
      if (meta.ip) await this.alerts.count('login_failures_ip', { subject: meta.ip, facts });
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
    const token = await this.prisma.$transaction(async (tx) => {
      const { token } = await this.setupTokens.issue(tx, { type: 'reset', realm, subjectId: user.id });
      await this.audit.record({ actor: actorFor(user), action: 'auth.password_reset_requested', meta }, tx);
      return token;
    });
    await this.email.sendPasswordReset(realm, user.email, token);
  }
}
