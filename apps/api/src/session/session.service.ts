import { Inject, Injectable } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { BACKGROUND_REQUEST_HEADER, type Realm, type SessionInfo } from '@payvo/schemas';
import { Clock } from '../common/clock.js';
import type { RequestMeta } from '../common/request-meta.js';
import { ENV, type Env } from '../config/env.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { SessionStore, sessionHash, type SessionData } from './session.store.js';

/** Activity is written back at most this often, so busy pages don't write on every request. */
const TOUCH_EVERY_MS = 60_000;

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

  private idleMs(realm: Realm): number {
    return (realm === 'admin' ? this.env.SESSION_IDLE_MINUTES_ADMIN : this.env.SESSION_IDLE_MINUTES_MERCHANT) * 60_000;
  }

  /** Signing in just took an email code, so the new session starts stepped up. */
  async start(reply: FastifyReply, realm: Realm, subjectId: string, meta: RequestMeta): Promise<void> {
    const id = this.crypto.randomToken();
    const now = this.clock.now().toISOString();
    await this.store.create(id, { realm, subjectId, createdAt: now, lastSeenAt: now, stepUpAt: now, ...meta }, this.ttlSeconds);
    reply.setCookie(SESSION_COOKIE[realm], id, {
      httpOnly: true,
      secure: this.env.COOKIE_SECURE,
      sameSite: 'lax',
      path: '/',
      maxAge: this.ttlSeconds,
    });
  }

  /**
   * The request's session, or null. Ends it once idle past the realm's limit (absolute expiry is
   * the store's TTL). User requests count as activity; background polling doesn't.
   */
  async read(req: FastifyRequest, realm: Realm): Promise<{ id: string; data: SessionData } | null> {
    const id = req.cookies?.[SESSION_COOKIE[realm]];
    if (!id) return null;
    const data = await this.store.get(id);
    if (!data || data.realm !== realm) return null;
    const now = this.clock.now().getTime();
    const lastSeen = Date.parse(data.lastSeenAt ?? data.createdAt);
    if (now - lastSeen > this.idleMs(realm)) {
      await this.store.destroy(id);
      return null;
    }
    if (req.headers[BACKGROUND_REQUEST_HEADER] !== '1' && now - lastSeen > TOUCH_EVERY_MS) {
      data.lastSeenAt = new Date(now).toISOString();
      await this.store.update(id, data);
    }
    return { id, data };
  }

  get stepUpWindowSeconds(): number {
    return this.env.STEP_UP_WINDOW_SECONDS;
  }

  /** True when the session took a fresh email code within the step-up window. */
  isSteppedUp(data: SessionData): boolean {
    return !!data.stepUpAt && this.clock.now().getTime() - Date.parse(data.stepUpAt) <= this.env.STEP_UP_WINDOW_SECONDS * 1000;
  }

  async markSteppedUp(id: string): Promise<void> {
    const data = await this.store.get(id);
    if (data) await this.store.update(id, { ...data, stepUpAt: this.clock.now().toISOString() });
  }

  async list(realm: Realm, subjectId: string, currentId: string): Promise<SessionInfo[]> {
    const current = sessionHash(currentId);
    return (await this.store.listFor(realm, subjectId))
      .map(({ hash, data }) => ({
        id: hash,
        createdAt: data.createdAt,
        lastSeenAt: data.lastSeenAt ?? data.createdAt,
        ip: data.ip ?? null,
        userAgent: data.userAgent ?? null,
        current: hash === current,
      }))
      .sort((a, b) => Number(b.current) - Number(a.current) || b.lastSeenAt.localeCompare(a.lastSeenAt));
  }

  /** Ends one of the user's other sessions. The current one signs out with `end`. */
  revokeOne(realm: Realm, subjectId: string, hash: string): Promise<boolean> {
    return this.store.destroyByHash(realm, subjectId, hash);
  }

  /** "Sign out everywhere else": every session of the user but this one. */
  async revokeOthers(realm: Realm, subjectId: string, currentId: string): Promise<number> {
    const current = sessionHash(currentId);
    const others = (await this.store.listFor(realm, subjectId)).filter((s) => s.hash !== current);
    for (const s of others) await this.store.destroyByHash(realm, subjectId, s.hash);
    return others.length;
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
