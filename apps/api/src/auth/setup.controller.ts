import { Body, Controller, Get, HttpCode, Param, Post, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import {
  otpResendBodySchema,
  otpVerifyBodySchema,
  setupPasswordBodySchema,
  setupProfileBodySchema,
  type OtpResendBody,
  type OtpVerifyBody,
  type SetupPasswordBody,
  type SetupProfileBody,
} from '@payvo/schemas';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { Public } from './guards.js';
import { SetupService } from './setup.service.js';
import { LIMITS, RateLimit } from '../rate-limit/rate-limit.js';

@Public()
@Controller('auth/setup/:token')
@RateLimit(...LIMITS.setup)
export class SetupController {
  constructor(private readonly setup: SetupService) {}

  @Get()
  describe(@Param('token') token: string, @Meta() meta: RequestMeta) {
    return this.setup.describe(token, meta);
  }

  @Post('password')
  @HttpCode(200)
  password(
    @Param('token') token: string,
    @Body(new ZodPipe(setupPasswordBodySchema)) body: SetupPasswordBody,
    @Meta() meta: RequestMeta,
  ) {
    return this.setup.setPassword(token, body, meta);
  }

  @Post('otp/resend')
  @HttpCode(200)
  resend(@Param('token') token: string, @Body(new ZodPipe(otpResendBodySchema)) body: OtpResendBody) {
    return this.setup.resendOtp(token, body.challengeId);
  }

  @Post('otp/verify')
  @HttpCode(200)
  verify(
    @Param('token') token: string,
    @Body(new ZodPipe(otpVerifyBodySchema)) body: OtpVerifyBody,
    @Res({ passthrough: true }) reply: FastifyReply,
    @Meta() meta: RequestMeta,
  ) {
    return this.setup.verifyOtp(token, body.challengeId, body.code, reply, meta);
  }

  @Post('profile')
  @HttpCode(200)
  profile(
    @Param('token') token: string,
    @Body(new ZodPipe(setupProfileBodySchema)) body: SetupProfileBody,
    @Res({ passthrough: true }) reply: FastifyReply,
    @Meta() meta: RequestMeta,
  ) {
    return this.setup.saveProfile(token, body, reply, meta);
  }
}
