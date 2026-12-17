import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import {
  otpResendBodySchema,
  otpVerifyBodySchema,
  realmSchema,
  type OtpResendBody,
  type OtpVerifyBody,
  type Realm,
  type SessionInfo,
} from '@payvo/schemas';
import { AuditService } from '../audit/audit.service.js';
import { apiError, notFound } from '../common/errors.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { LIMITS, RateLimit } from '../rate-limit/rate-limit.js';
import { SessionService } from '../session/session.service.js';
import { actorFor } from './auth.service.js';
import { CurrentAuth, RequireSession, type AuthContext } from './guards.js';
import { OtpService, type OtpIssued } from './otp.service.js';

const realmPipe = new ZodPipe(realmSchema);

/**
 * The signed-in user's own security (docs/SECURITY.md, S2): step-up codes before sensitive
 * actions, and "Your sessions". Same routes for admin and merchant users, each on its own realm.
 */
@Controller('auth/:realm')
@RequireSession('param')
export class AccountSecurityController {
  constructor(
    private readonly otp: OtpService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  /** Emails a code to the signed-in user. Verifying it covers sensitive actions for a while. */
  @Post('step-up')
  @RateLimit(...LIMITS.otp)
  @HttpCode(200)
  stepUp(@Param('realm', realmPipe) realm: Realm, @CurrentAuth() auth: AuthContext): Promise<OtpIssued> {
    return this.otp.issue({ realm, purpose: 'STEP_UP' }, auth.user.id, auth.user.email);
  }

  @Post('step-up/resend')
  @RateLimit(...LIMITS.otp)
  @HttpCode(200)
  async resend(
    @Param('realm', realmPipe) realm: Realm,
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(otpResendBodySchema)) body: OtpResendBody,
  ): Promise<OtpIssued> {
    return this.otp.resend(body.challengeId, { realm, purpose: 'STEP_UP' }, auth.user.email);
  }

  @Post('step-up/verify')
  @RateLimit(...LIMITS.otp)
  @HttpCode(200)
  async verify(
    @Param('realm', realmPipe) realm: Realm,
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(otpVerifyBodySchema)) body: OtpVerifyBody,
    @Meta() meta: RequestMeta,
  ): Promise<{ validForSeconds: number }> {
    const subjectId = await this.otp.verify(body.challengeId, body.code, { realm, purpose: 'STEP_UP' });
    // A code emailed to someone else can't step up this session.
    if (subjectId !== auth.user.id) throw apiError(404, 'OTP_NOT_FOUND', 'This code is no longer valid. Request a new one.');
    await this.sessions.markSteppedUp(auth.sessionId);
    await this.audit.record({ actor: actorFor(auth.user), action: 'auth.step_up', meta });
    return { validForSeconds: this.sessions.stepUpWindowSeconds };
  }

  @Get('sessions')
  list(@Param('realm', realmPipe) realm: Realm, @CurrentAuth() auth: AuthContext): Promise<SessionInfo[]> {
    return this.sessions.list(realm, auth.user.id, auth.sessionId);
  }

  /** Signs out every other browser. */
  @Post('sessions/revoke-others')
  @HttpCode(200)
  async revokeOthers(@Param('realm', realmPipe) realm: Realm, @CurrentAuth() auth: AuthContext, @Meta() meta: RequestMeta) {
    const revoked = await this.sessions.revokeOthers(realm, auth.user.id, auth.sessionId);
    await this.audit.record({ actor: actorFor(auth.user), action: 'auth.sessions_revoked', after: { revoked }, meta });
    return { revoked };
  }

  /** Signs out one other browser. The current one uses logout. */
  @Delete('sessions/:id')
  @HttpCode(204)
  async revoke(@Param('realm', realmPipe) realm: Realm, @Param('id') id: string, @CurrentAuth() auth: AuthContext, @Meta() meta: RequestMeta) {
    if (!/^[0-9a-f]{64}$/.test(id) || !(await this.sessions.revokeOne(realm, auth.user.id, id))) throw notFound('Session');
    await this.audit.record({ actor: actorFor(auth.user), action: 'auth.session_revoked', meta });
  }
}
