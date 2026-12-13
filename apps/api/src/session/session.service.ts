import { Inject, Injectable } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Realm } from '@payvo/schemas';
import { Clock } from '../common/clock.js';
import type { RequestMeta } from '../common/request-meta.js';
import { ENV, type Env } from '../config/env.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { SessionStore, type SessionData } from './session.store.js';

/** One cookie per realm: admin.payvo.io and merchant.payvo.io never share a session. */
export const SESSION_COOKIE: Record<Realm, string> = {
  admin: 'payvo_admin_sid',
  merchant: 'payvo_merchant_sid',
};

@Injectable()
export class SessionService {
  constructor(
    private readonly store: SessionStore,
    private readonly crypto: CryptoService,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private get ttlSeconds(): number {
    return Math.round(this.env.SESSION_TTL_HOURS * 3600);
  }

  async start(reply: FastifyReply, realm: Realm, subjectId: string, meta: RequestMeta): Promise<void> {
    const id = this.crypto.randomToken();
    await this.store.create(id, { realm, subjectId, createdAt: this.clock.now().toISOString(), ...meta }, this.ttlSeconds);
    reply.setCookie(SESSION_COOKIE[realm], id, {
      httpOnly: true,
      secure: this.env.COOKIE_SECURE,
      sameSite: 'lax',
      path: '/',
      maxAge: this.ttlSeconds,
    });
  }

  async read(req: FastifyRequest, realm: Realm): Promise<{ id: string; data: SessionData } | null> {
    const id = req.cookies?.[SESSION_COOKIE[realm]];
    if (!id) return null;
    const data = await this.store.get(id);
    return data && data.realm === realm ? { id, data } : null;
  }

  async end(req: FastifyRequest, reply: FastifyReply, realm: Realm): Promise<void> {
    const id = req.cookies?.[SESSION_COOKIE[realm]];
    if (id) await this.store.destroy(id);
    reply.clearCookie(SESSION_COOKIE[realm], { path: '/' });
  }

  revokeAll(realm: Realm, subjectId: string): Promise<void> {
    return this.store.destroyAllFor(realm, subjectId);
  }
}
