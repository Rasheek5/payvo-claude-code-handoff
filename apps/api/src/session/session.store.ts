import { createHash } from 'node:crypto';
import type { Redis } from 'ioredis';
import type { Realm } from '@payvo/schemas';

export interface SessionData {
  realm: Realm;
  subjectId: string;
  createdAt: string;
  ip?: string;
  userAgent?: string;
}

/**
 * Server-side sessions. Keys use SHA-256 of the session id, so a Redis dump
 * does not expose usable cookies.
 */
export abstract class SessionStore {
  abstract create(id: string, data: SessionData, ttlSeconds: number): Promise<void>;
  abstract get(id: string): Promise<SessionData | null>;
  abstract destroy(id: string): Promise<void>;
  /** Revoke every session of a user (password reset, suspension). */
  abstract destroyAllFor(realm: Realm, subjectId: string): Promise<void>;
}

const h = (id: string) => createHash('sha256').update(id).digest('hex');
const sessKey = (id: string) => `sess:${h(id)}`;
const subKey = (realm: Realm, subjectId: string) => `sess-sub:${realm}:${subjectId}`;

export class RedisSessionStore extends SessionStore {
  constructor(private readonly redis: Redis) {
    super();
  }

  async create(id: string, data: SessionData, ttl: number): Promise<void> {
    const sk = subKey(data.realm, data.subjectId);
    await this.redis
      .multi()
      .set(sessKey(id), JSON.stringify(data), 'EX', ttl)
      .sadd(sk, h(id))
      .expire(sk, ttl, 'GT')
      .expire(sk, ttl, 'NX')
      .exec();
  }

  async get(id: string): Promise<SessionData | null> {
    const raw = await this.redis.get(sessKey(id));
    return raw ? (JSON.parse(raw) as SessionData) : null;
  }

  async destroy(id: string): Promise<void> {
    const data = await this.get(id);
    const m = this.redis.multi().del(sessKey(id));
    if (data) m.srem(subKey(data.realm, data.subjectId), h(id));
    await m.exec();
  }

  async destroyAllFor(realm: Realm, subjectId: string): Promise<void> {
    const sk = subKey(realm, subjectId);
    const hashes = await this.redis.smembers(sk);
    const m = this.redis.multi().del(sk);
    for (const hash of hashes) m.del(`sess:${hash}`);
    await m.exec();
  }
}

/** In-process store for tests. */
export class MemorySessionStore extends SessionStore {
  private readonly sessions = new Map<string, { data: SessionData; expiresAt: number }>();

  async create(id: string, data: SessionData, ttl: number): Promise<void> {
    this.sessions.set(h(id), { data, expiresAt: Date.now() + ttl * 1000 });
  }

  async get(id: string): Promise<SessionData | null> {
    const s = this.sessions.get(h(id));
    if (!s || s.expiresAt < Date.now()) return null;
    return s.data;
  }

  async destroy(id: string): Promise<void> {
    this.sessions.delete(h(id));
  }

  async destroyAllFor(realm: Realm, subjectId: string): Promise<void> {
    for (const [k, s] of this.sessions) {
      if (s.data.realm === realm && s.data.subjectId === subjectId) this.sessions.delete(k);
    }
  }
}
