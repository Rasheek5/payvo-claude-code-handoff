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
import { can, realmSchema, type AdminModule, type Realm } from '@payvo/schemas';
import { apiError } from '../common/errors.js';
import { SessionService } from '../session/session.service.js';
import { UsersService, type AuthUser } from '../users/users.service.js';

const PUBLIC_KEY = 'payvo:public';
const REALM_KEY = 'payvo:realm';
const PERMISSION_KEY = 'payvo:permission';

/** Opt out of the default-deny session guard. */
export const Public = () => SetMetadata(PUBLIC_KEY, true);

/** Require a session of this realm. 'param' = use the :realm route param. */
export const RequireSession = (realm: Realm | 'param') => SetMetadata(REALM_KEY, realm);

/** Require an admin session whose role grants `access` on `module` (rbac.ts). */
export const RequirePermission = (module: AdminModule, access: 'view' | 'edit') =>
  applyDecorators(SetMetadata(REALM_KEY, 'admin'), SetMetadata(PERMISSION_KEY, { module, access }));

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
 * Global guard, default deny: every route must be @Public() or declare a realm.
 * Re-reads the user on each request so suspension takes effect immediately.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
    private readonly users: UsersService,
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
      throw apiError(403, 'FORBIDDEN', 'You do not have permission to do this');
    }
    req.auth = { realm, user, sessionId: session.id };
    return true;
  }
}
