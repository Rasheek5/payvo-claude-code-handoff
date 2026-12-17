import { applyDecorators, createParamDecorator, Injectable, SetMetadata, UseGuards, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { MERCHANT_KEY_RESOURCE_LABELS, type MerchantKeyResource, type MerchantKeyScope } from '@payvo/schemas';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Public } from '../auth/guards.js';
import { apiError } from '../common/errors.js';
import { ipAllowed, MerchantApiKeysService, type MerchantCaller } from '../merchants/merchant-api-keys.service.js';
import { API_KEY_LIMIT, RateLimitService } from '../rate-limit/rate-limit.js';
import { SecurityAlerts } from '../security/security-alerts.service.js';

const RESOURCE = 'payvo:merchant-api-resource';

declare module 'fastify' {
  interface FastifyRequest {
    merchantCaller?: MerchantCaller;
  }
}

/**
 * `Authorization: Bearer pvsk_…`. Cookies are never accepted on /v1, so CSRF does not apply.
 * Then the key's limits (docs/SECURITY.md, S5): the request must come from an allowed address,
 * and the key needs `<resource>:read` for GET or `<resource>:write` for anything else.
 */
@Injectable()
export class MerchantKeyGuard implements CanActivate {
  constructor(
    private readonly keys: MerchantApiKeysService,
    private readonly limits: RateLimitService,
    private readonly reflector: Reflector,
    private readonly alerts: SecurityAlerts,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<FastifyRequest>();
    const match = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '');
    const caller = match ? await this.keys.authenticate(match[1]!) : null;
    if (!caller) throw apiError(401, 'INVALID_API_KEY', 'Provide a valid secret key: Authorization: Bearer pvsk_…');
    // Per key, so one merchant's integration can't exhaust the API for everyone.
    await this.limits.consume(API_KEY_LIMIT, caller.keyId, ctx.switchToHttp().getResponse<FastifyReply>());

    if (!ipAllowed(caller.allowedIps, req.ip)) {
      await this.alerts.raise('api_key_ip_blocked', {
        subject: caller.keyId,
        merchantId: caller.merchantId,
        entityType: 'MerchantApiKey',
        entityId: caller.keyId,
        facts: { ip: req.ip, mode: caller.mode },
      });
      throw apiError(403, 'IP_NOT_ALLOWED', `This API key does not accept requests from ${req.ip}`);
    }

    const resource = this.reflector.getAllAndOverride<MerchantKeyResource>(RESOURCE, [ctx.getHandler(), ctx.getClass()]);
    const access = req.method === 'GET' || req.method === 'HEAD' ? 'read' : 'write';
    const scope: MerchantKeyScope = `${resource}:${access}`;
    if (!caller.scopes.includes(scope)) {
      throw apiError(403, 'API_KEY_SCOPE', `This API key can't ${access} ${MERCHANT_KEY_RESOURCE_LABELS[resource].toLowerCase()} (needs ${scope})`);
    }
    req.merchantCaller = caller;
    return true;
  }
}

/** Public merchant API route: no session, merchant secret key instead, which needs a scope on `resource`. */
export const MerchantApi = (resource: MerchantKeyResource) => applyDecorators(Public(), SetMetadata(RESOURCE, resource), UseGuards(MerchantKeyGuard));

export const Caller = createParamDecorator((_: unknown, ctx: ExecutionContext): MerchantCaller => {
  const caller = ctx.switchToHttp().getRequest<FastifyRequest>().merchantCaller;
  if (!caller) throw apiError(401, 'INVALID_API_KEY', 'Provide a valid secret key');
  return caller;
});
