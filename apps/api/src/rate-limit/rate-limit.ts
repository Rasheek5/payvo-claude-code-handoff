import { CanActivate, ExecutionContext, Inject, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { createHash } from 'node:crypto';
import { MERCHANT_KEY_RATE_LIMIT_PER_MINUTE } from '@payvo/schemas';
import { apiError } from '../common/errors.js';
import { ENV, type Env } from '../config/env.js';
import { RateLimiter } from './rate-limiter.js';

/**
 * Request limits (docs/SECURITY.md, backend). Every request counts against a per-IP limit;
 * sensitive routes add their own with `@RateLimit(...)`. Over a limit the API answers 429 with
 * Retry-After. Subjects are hashed, so Redis never holds emails, tokens or keys.
 */
export interface LimitRule {
  /** Bucket name, unique per rule. */
  name: string;
  limit: number;
  windowSec: number;
  /** What is counted: the client IP, the email in the body, or a route param (e.g. a setup token). */
  by: 'ip' | 'email' | { param: string };
}

const RULES_KEY = 'payvo:rate-limit';
const SKIP_KEY = 'payvo:rate-limit-skip';

export const RateLimit = (...rules: LimitRule[]) => SetMetadata(RULES_KEY, rules);
/** Server-to-server routes that prove themselves another way (signed vendor webhooks, health). */
export const SkipRateLimit = () => SetMetadata(SKIP_KEY, true);

const MINUTE = 60;
/**
 * Every request, per client IP. Generous: a busy dashboard polls and a merchant's server calls
 * from one IP (its own cap is per key, below); this stops floods.
 */
export const GLOBAL_IP_LIMIT: LimitRule = { name: 'ip', limit: 1200, windowSec: MINUTE, by: 'ip' };

/** Shared rule sets for the routes that guard accounts and public pages. */
export const LIMITS = {
  /** Password check: per account (stops guessing one account) and per IP (stops stuffing many). */
  login: [
    { name: 'login:email', limit: 10, windowSec: 15 * MINUTE, by: 'email' },
    { name: 'login:ip', limit: 50, windowSec: 15 * MINUTE, by: 'ip' },
  ],
  /** OTP verify and resend. Each challenge also has its own attempt cap. */
  otp: [{ name: 'otp:ip', limit: 30, windowSec: 15 * MINUTE, by: 'ip' }],
  /** Reset emails: never flood one inbox, never enumerate from one IP. */
  forgot: [
    { name: 'forgot:email', limit: 5, windowSec: 60 * MINUTE, by: 'email' },
    { name: 'forgot:ip', limit: 20, windowSec: 60 * MINUTE, by: 'ip' },
  ],
  /** Account setup links: per link and per IP. */
  setup: [
    { name: 'setup:token', limit: 30, windowSec: 15 * MINUTE, by: { param: 'token' } },
    { name: 'setup:ip', limit: 60, windowSec: 15 * MINUTE, by: 'ip' },
  ],
  /** Customer-facing pages (checkout, invoices, mandates, logos): read often, by anyone. */
  publicPage: [{ name: 'public:ip', limit: 120, windowSec: MINUTE, by: 'ip' }],
  /** File uploads (KYC documents, logo). */
  upload: [{ name: 'upload:ip', limit: 60, windowSec: 15 * MINUTE, by: 'ip' }],
} satisfies Record<string, LimitRule[]>;

/** Merchant API, per secret key: ~20 requests a second sustained. */
export const API_KEY_LIMIT = { name: 'apikey', limit: MERCHANT_KEY_RATE_LIMIT_PER_MINUTE, windowSec: MINUTE };

/** The counter key for one rule and subject. Hashed: Redis never holds emails, tokens or key ids. */
export const bucketKey = (rule: Pick<LimitRule, 'name'>, subject: string) =>
  `${rule.name}:${createHash('sha256').update(subject).digest('base64url').slice(0, 22)}`;

function subjectOf(rule: LimitRule, req: FastifyRequest): string | null {
  if (rule.by === 'ip') return req.ip;
  if (rule.by === 'email') {
    const email = (req.body as { email?: unknown } | undefined)?.email;
    return typeof email === 'string' ? email.trim().toLowerCase() : null;
  }
  const v = (req.params as Record<string, string | undefined>)[rule.by.param];
  return v ?? null;
}

@Injectable()
export class RateLimitService {
  constructor(
    private readonly limiter: RateLimiter,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Counts one request against `rule` for `subject`; throws 429 when over the limit. */
  async consume(rule: Pick<LimitRule, 'name' | 'limit' | 'windowSec'>, subject: string, reply: FastifyReply): Promise<void> {
    if (!this.env.RATE_LIMIT_ENABLED) return;
    const { count, resetSec } = await this.limiter.hit(bucketKey(rule, subject), rule.windowSec);
    if (count <= rule.limit) return;
    reply.header('retry-after', String(resetSec));
    throw apiError(429, 'RATE_LIMITED', 'Too many requests. Please wait a moment and try again.', { retryAfter: resetSec });
  }
}

/** Global guard: the per-IP limit on every request, then the route's own rules. */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly limits: RateLimitService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(SKIP_KEY, targets)) return true;
    const req = ctx.switchToHttp().getRequest<FastifyRequest>();
    const reply = ctx.switchToHttp().getResponse<FastifyReply>();
    const rules = [GLOBAL_IP_LIMIT, ...(this.reflector.getAllAndMerge<LimitRule[]>(RULES_KEY, targets) ?? [])];
    for (const rule of rules) {
      const subject = subjectOf(rule, req);
      if (subject) await this.limits.consume(rule, subject, reply);
    }
    return true;
  }
}
