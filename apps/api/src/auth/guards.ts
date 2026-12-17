import {
  applyDecorators,
  createParamDecorator,
  Injectable,
  SetMetadata,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { can, canMerchant, realmSchema, type AdminModule, type MerchantModule, type Realm } from '@payvo/schemas';
import { apiError } from '../common/errors.js';
import { SecurityAlerts } from '../security/security-alerts.service.js';
import { SessionService } from '../session/session.service.js';
import { UsersService, type AuthUser } from '../users/users.service.js';

const PUBLIC_KEY = 'payvo:public';
const REALM_KEY = 'payvo:realm';
const PERMISSION_KEY = 'payvo:permission';
const MERCHANT_PERMISSION_KEY = 'payvo:merchant-permission';
const STEP_UP_KEY = 'payvo:step-up';

/** Opt out of the default-deny session guard. */
export const Public = () => SetMetadata(PUBLIC_KEY, true);

/** Require a session of this realm. 'param' = use the :realm route param. */
export const RequireSession = (realm: Realm | 'param') => SetMetadata(REALM_KEY, realm);

/** Require an admin session whose role grants `access` on `module` (rbac.ts). */
export const RequirePermission = (module: AdminModule, access: 'view' | 'edit') =>
  applyDecorators(SetMetadata(REALM_KEY, 'admin'), SetMetadata(PERMISSION_KEY, { module, access }));

/**
 * Require a merchant panel session: the merchant is approved and the user's role grants
 * `access` on `module` (merchant-rbac.ts). Handlers scope every query with @PanelMerchant().
 */
export const RequireMerchantPermission = (module: MerchantModule, access: 'view' | 'edit') =>
  applyDecorators(SetMetadata(REALM_KEY, 'merchant'), SetMetadata(MERCHANT_PERMISSION_KEY, { module, access }));

/**
 * Sensitive action: the session must have taken a fresh email code in the last
 * STEP_UP_WINDOW_SECONDS, 10 minutes by default (signing in counts). Otherwise 403 STEP_UP_REQUIRED; the panels then ask
 * for a code (POST /auth/:realm/step-up) and retry. Use for moving money, revealing bank details or
 * secrets, issuing keys and changing who has access.
 */
export const RequireStepUp = () => SetMetadata(STEP_UP_KEY, true);

export interface AuthContext {
  realm: Realm;
  user: AuthUser;
  sessionId: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthContext;
  }
}

export const CurrentAuth = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthContext => {
  const auth = ctx.switchToHttp().getRequest<FastifyRequest>().auth;
  if (!auth) throw apiError(401, 'UNAUTHENTICATED', 'Sign in to continue');
  return auth;
});

/**
 * The signed-in merchant user's merchant id: the scope for every merchant panel query.
 * Only on routes behind @RequireMerchantPermission (or a merchant session).
 */
export const PanelMerchant = createParamDecorator((_: unknown, ctx: ExecutionContext): string => {
  const merchantId = ctx.switchToHttp().getRequest<FastifyRequest>().auth?.user.merchantId;
  if (!merchantId) throw apiError(403, 'FORBIDDEN', 'Not a merchant user');
  return merchantId;
});

/**
 * Global guard, default deny: every route must be @Public() or declare a realm.
 * Re-reads the user on each request so suspension takes effect immediately.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
    private readonly users: UsersService,
    private readonly alerts: SecurityAlerts,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true;

    const req = ctx.switchToHttp().getRequest<FastifyRequest>();
    const declared = this.reflector.getAllAndOverride<Realm | 'param' | undefined>(REALM_KEY, targets);
    if (!declared) throw apiError(403, 'FORBIDDEN', 'Route has no access policy');
    const realmParse = realmSchema.safeParse(declared === 'param' ? (req.params as Record<string, string>).realm : declared);
    if (!realmParse.success) throw apiError(404, 'FORBIDDEN', 'Not found');
    const realm = realmParse.data;

    const session = await this.sessions.read(req, realm);
    if (!session) throw apiError(401, 'UNAUTHENTICATED', 'Sign in to continue');
    const user = await this.users.find(realm, { id: session.data.subjectId });
    if (!user || user.status !== 'ACTIVE') throw apiError(401, 'UNAUTHENTICATED', 'Sign in to continue');

    const perm = this.reflector.getAllAndOverride<{ module: AdminModule; access: 'view' | 'edit' } | undefined>(
      PERMISSION_KEY,
      targets,
    );
    if (perm && !(user.role && can(user.role, perm.module, perm.access))) {
      throw await this.denied(realm, user, req);
    }
    const merchantPerm = this.reflector.getAllAndOverride<{ module: MerchantModule; access: 'view' | 'edit' } | undefined>(MERCHANT_PERMISSION_KEY, targets);
    if (merchantPerm) {
      if (user.merchant?.status !== 'APPROVED') throw apiError(403, 'FORBIDDEN', 'Available once your account is approved');
      if (!(user.merchantRole && canMerchant(user.merchantRole.permissions, merchantPerm.module, merchantPerm.access))) {
        throw await this.denied(realm, user, req, 'Your role does not allow this');
      }
    }
    if (this.reflector.getAllAndOverride<boolean>(STEP_UP_KEY, targets) && !this.sessions.isSteppedUp(session.data)) {
      throw apiError(403, 'STEP_UP_REQUIRED', 'Confirm it’s you: enter the code we email you to continue.');
    }
    req.auth = { realm, user, sessionId: session.id };
    return true;
  }

  /** A role refusal. Many in a row look like someone probing what an account can reach. */
  private async denied(realm: Realm, user: AuthUser, req: FastifyRequest, message = 'You do not have permission to do this') {
    await this.alerts.count('access_denied', {
      subject: `${realm}:${user.id}`,
      merchantId: user.merchantId ?? null,
      entityType: realm === 'admin' ? 'AdminUser' : 'MerchantUser',
      entityId: user.id,
      facts: { realm, lastPath: `${req.method} ${req.url.split('?')[0]}` },
    });
    return apiError(403, 'FORBIDDEN', message);
  }
}
