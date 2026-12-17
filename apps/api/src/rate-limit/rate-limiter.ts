import type { Redis } from 'ioredis';
import type { Clock } from '../common/clock.js';

/**
 * Fixed-window request counters. `hit` adds one request to `key`'s current window and returns
 * the count so far and the seconds until the window resets. Redis in every running process (so
 * limits hold across API instances); memory in tests.
 */
export abstract class RateLimiter {
  abstract hit(key: string, windowSec: number): Promise<{ count: number; resetSec: number }>;
}

export class RedisRateLimiter extends RateLimiter {
  constructor(private readonly redis: Redis) {
    super();
  }

  async hit(key: string, windowSec: number) {
    const window = Math.floor(Date.now() / 1000 / windowSec);
    const k = `rl:${key}:${window}`;
    const res = await this.redis.multi().incr(k).expire(k, windowSec, 'NX').exec();
    const count = Number(res?.[0]?.[1] ?? 0);
    return { count, resetSec: windowSec - (Math.floor(Date.now() / 1000) % windowSec) };
  }
}

export class MemoryRateLimiter extends RateLimiter {
  private readonly counts = new Map<string, number>();

  constructor(private readonly clock: Pick<Clock, 'now'>) {
    super();
  }

  async hit(key: string, windowSec: number) {
    const nowSec = Math.floor(this.clock.now().getTime() / 1000);
    const k = `${key}:${Math.floor(nowSec / windowSec)}`;
    const count = (this.counts.get(k) ?? 0) + 1;
    this.counts.set(k, count);
    return { count, resetSec: windowSec - (nowSec % windowSec) };
  }
}
