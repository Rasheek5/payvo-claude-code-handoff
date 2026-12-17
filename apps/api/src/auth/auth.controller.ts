import { Body, Controller, Get, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  forgotBodySchema,
  loginBodySchema,
  otpResendBodySchema,
  otpVerifyBodySchema,
  realmSchema,
  ROLE_PERMISSIONS,
  type ForgotBody,
  type LoginBody,
  type OtpResendBody,
  type OtpVerifyBody,
  type Realm,
} from '@payvo/schemas';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { AuditService } from '../audit/audit.service.js';
import { SessionService } from '../session/session.service.js';
import { publicUser } from '../users/users.service.js';
import { AuthService, actorFor } from './auth.service.js';
import { CurrentAuth, Public, RequireSession, type AuthContext } from './guards.js';
import { LIMITS, RateLimit } from '../rate-limit/rate-limit.js';

const realmPipe = new ZodPipe(realmSchema);

/** /auth/admin/* and /auth/merchant/* — same flow, separate users and cookies. */
@Controller('auth/:realm')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  @Public()
  @RateLimit(...LIMITS.login)
  @Post('login')
  @HttpCode(200)
  login(@Param('realm', realmPipe) realm: Realm, @Body(new ZodPipe(loginBodySchema)) body: LoginBody, @Meta() meta: RequestMeta) {
    return this.auth.login(realm, body, meta);
  }

  @Public()
  @RateLimit(...LIMITS.otp)
  @Post('otp/resend')
  @HttpCode(200)
  resend(@Param('realm', realmPipe) realm: Realm, @Body(new ZodPipe(otpResendBodySchema)) body: OtpResendBody) {
    return this.auth.resendLoginOtp(realm, body.challengeId);
  }

  @Public()
  @RateLimit(...LIMITS.otp)
  @Post('otp/verify')
  @HttpCode(200)
  verify(
    @Param('realm', realmPipe) realm: Realm,
    @Body(new ZodPipe(otpVerifyBodySchema)) body: OtpVerifyBody,
    @Res({ passthrough: true }) reply: FastifyReply,
    @Meta() meta: RequestMeta,
  ) {
    return this.auth.verifyLoginOtp(realm, body.challengeId, body.code, reply, meta);
  }

  @Public()
  @RateLimit(...LIMITS.forgot)
  @Post('forgot')
  @HttpCode(202)
  async forgot(@Param('realm', realmPipe) realm: Realm, @Body(new ZodPipe(forgotBodySchema)) body: ForgotBody, @Meta() meta: RequestMeta) {
    await this.auth.forgotPassword(realm, body.email, meta);
    return { ok: true };
  }

  @RequireSession('param')
  @Post('logout')
  @HttpCode(204)
  async logout(
    @CurrentAuth() auth: AuthContext,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @Meta() meta: RequestMeta,
  ) {
    await this.sessions.end(req, reply, auth.realm);
    await this.audit.record({ actor: actorFor(auth.user), action: 'auth.logout', meta });
  }

  @RequireSession('param')
  @Get('me')
  me(@CurrentAuth() auth: AuthContext) {
    return {
      user: publicUser(auth.user),
      ...(auth.user.role ? { permissions: ROLE_PERMISSIONS[auth.user.role] } : {}),
      ...(auth.user.merchantRole
        ? { role: { id: auth.user.merchantRole.id, name: auth.user.merchantRole.name, isOwner: auth.user.merchantRole.isOwner }, permissions: auth.user.merchantRole.permissions, merchant: auth.user.merchant }
        : {}),
    };
  }
}
