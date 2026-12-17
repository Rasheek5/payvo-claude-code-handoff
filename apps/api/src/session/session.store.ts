import { createHash } from 'node:crypto';
import type { Redis } from 'ioredis';
import type { Realm } from '@payvo/schemas';

export interface SessionData {
  realm: Realm;
  subjectId: string;
  createdAt: string;
  /** Last user activity (not background polling), for the idle timeout. */
  lastSeenAt: string;
  /** Last fresh email code, for sensitive actions. Signing in sets it. */
  stepUpAt?: string;
  ip?: string;
  userAgent?: string;
}

/** A stored session, by its key hash: safe to show and to address ("Your sessions"). */
export interface StoredSession {
  hash: string;
  data: SessionData;
}

/**
 * Server-side sessions. Keys use SHA-256 of the session id, so a Redis dump
 * does not expose usable cookies.
 */
export abstract class SessionStore {
  abstract create(id: string, data: SessionData, ttlSeconds: number): Promise<void>;
  abstract get(id: string): Promise<SessionData | null>;
  /** Replaces a live session's data, keeping its absolute expiry. No-op if it has ended. */
  abstract update(id: string, data: SessionData): Promise<void>;
  abstract destroy(id: string): Promise<void>;
  /** Every live session of a user. */
  abstract listFor(realm: Realm, subjectId: string): Promise<StoredSession[]>;
  /** Ends one of a user's sessions by hash. False if it isn't theirs or has ended. */
  abstract destroyByHash(realm: Realm, subjectId: string, hash: string): Promise<boolean>;
  /** Revoke every session of a user (password reset, suspension). */
  abstract destroyAllFor(realm: Realm, subjectId: string): Promise<void>;
}

export const sessionHash = (id: string) => createHash('sha256').update(id).digest('hex');
const sessKey = (hash: string) => `sess:${hash}`;
const subKey = (realm: Realm, subjectId: string) => `sess-sub:${realm}:${subjectId}`;

export class RedisSessionStore extends SessionStore {
  constructor(private readonly redis: Redis) {
    super();
  }

  async create(id: string, data: SessionData, ttl: number): Promise<void> {
    const sk = subKey(data.realm, data.subjectId);
    await this.redis
      .multi()
      .set(sessKey(sessionHash(id)), JSON.stringify(data), 'EX', ttl)
      .sadd(sk, sessionHash(id))
      .expire(sk, ttl, 'GT')
      .expire(sk, ttl, 'NX')
      .exec();
  }

  async get(id: string): Promise<SessionData | null> {
    const raw = await this.redis.get(sessKey(sessionHash(id)));
    return raw ? (JSON.parse(raw) as SessionData) : null;
  }

  async update(id: string, data: SessionData): Promise<void> {
    await this.redis.set(sessKey(sessionHash(id)), JSON.stringify(data), 'KEEPTTL', 'XX');
  }

  async destroy(id: string): Promise<void> {
    const data = await this.get(id);
    const m = this.redis.multi().del(sessKey(sessionHash(id)));
    if (data) m.srem(subKey(data.realm, data.subjectId), sessionHash(id));
    await m.exec();
  }

  async listFor(realm: Realm, subjectId: string): Promise<StoredSession[]> {
    const sk = subKey(realm, subjectId);
    const hashes = await this.redis.smembers(sk);
    if (!hashes.length) return [];
    const raws = await this.redis.mget(hashes.map(sessKey));
    const out: StoredSession[] = [];
    const ended: string[] = [];
    hashes.forEach((hash, i) => (raws[i] ? out.push({ hash, data: JSON.parse(raws[i]!) as SessionData }) : ended.push(hash)));
    if (ended.length) await this.redis.srem(sk, ...ended);
    return out;
  }

  async destroyByHash(realm: Realm, subjectId: string, hash: string): Promise<boolean> {
    const sk = subKey(realm, subjectId);
    if (!(await this.redis.sismember(sk, hash))) return false;
    const [[, deleted]] = (await this.redis.multi().del(sessKey(hash)).srem(sk, hash).exec()) as [[Error | null, number]];
    return deleted === 1;
  }

  async destroyAllFor(realm: Realm, subjectId: string): Promise<void> {
    const sk = subKey(realm, subjectId);
    const hashes = await this.redis.smembers(sk);
    const m = this.redis.multi().del(sk);
    for (const hash of hashes) m.del(sessKey(hash));
    await m.exec();
  }
}

/** In-process store for tests. */
export class MemorySessionStore extends SessionStore {
  private readonly sessions = new Map<string, { data: SessionData; expiresAt: number }>();

  private live(hash: string) {
    const s = this.sessions.get(hash);
    if (s && s.expiresAt < Date.now()) this.sessions.delete(hash);
    return s && s.expiresAt >= Date.now() ? s : undefined;
  }

  async create(id: string, data: SessionData, ttl: number): Promise<void> {
    this.sessions.set(sessionHash(id), { data, expiresAt: Date.now() + ttl * 1000 });
  }

  async get(id: string): Promise<SessionData | null> {
    return this.live(sessionHash(id))?.data ?? null;
  }

  async update(id: string, data: SessionData): Promise<void> {
    const s = this.live(sessionHash(id));
    if (s) s.data = data;
  }

  async destroy(id: string): Promise<void> {
    this.sessions.delete(sessionHash(id));
  }

  async listFor(realm: Realm, subjectId: string): Promise<StoredSession[]> {
    return [...this.sessions.keys()]
      .map((hash) => ({ hash, s: this.live(hash) }))
      .filter((x) => x.s && x.s.data.realm === realm && x.s.data.subjectId === subjectId)
      .map((x) => ({ hash: x.hash, data: x.s!.data }));
  }

  async destroyByHash(realm: Realm, subjectId: string, hash: string): Promise<boolean> {
    const s = this.live(hash);
    if (!s || s.data.realm !== realm || s.data.subjectId !== subjectId) return false;
    return this.sessions.delete(hash);
  }

  async destroyAllFor(realm: Realm, subjectId: string): Promise<void> {
    for (const [k, s] of this.sessions) {
      if (s.data.realm === realm && s.data.subjectId === subjectId) this.sessions.delete(k);
    }
  }
}
