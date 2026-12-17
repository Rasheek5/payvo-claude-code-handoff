import { applyDecorators, createParamDecorator, Injectable, UseGuards, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Public } from '../auth/guards.js';
import { apiError } from '../common/errors.js';
import { MerchantApiKeysService, type MerchantCaller } from '../merchants/merchant-api-keys.service.js';
import { API_KEY_LIMIT, RateLimitService } from '../rate-limit/rate-limit.js';

declare module 'fastify' {
  interface FastifyRequest {
    merchantCaller?: MerchantCaller;
  }
}

/** `Authorization: Bearer pvsk_…`. Cookies are never accepted on /v1, so CSRF does not apply. */
@Injectable()
export class MerchantKeyGuard implements CanActivate {
  constructor(
    private readonly keys: MerchantApiKeysService,
    private readonly limits: RateLimitService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<FastifyRequest>();
    const match = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '');
    const caller = match ? await this.keys.authenticate(match[1]!) : null;
    if (!caller) throw apiError(401, 'INVALID_API_KEY', 'Provide a valid secret key: Authorization: Bearer pvsk_…');
    // Per key, so one merchant's integration can't exhaust the API for everyone.
    await this.limits.consume(API_KEY_LIMIT, caller.keyId, ctx.switchToHttp().getResponse<FastifyReply>());
    req.merchantCaller = caller;
    return true;
  }
}

/** Public merchant API route: no session, merchant secret key instead. */
export const MerchantApi = () => applyDecorators(Public(), UseGuards(MerchantKeyGuard));

export const Caller = createParamDecorator((_: unknown, ctx: ExecutionContext): MerchantCaller => {
  const caller = ctx.switchToHttp().getRequest<FastifyRequest>().merchantCaller;
  if (!caller) throw apiError(401, 'INVALID_API_KEY', 'Provide a valid secret key');
  return caller;
});
