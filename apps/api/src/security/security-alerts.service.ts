import { Inject, Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import { ENV, type Env } from '../config/env.js';
import { redact } from '../common/redact.js';
import { EmailService } from '../email/email.service.js';
import { RateLimiter } from '../rate-limit/rate-limiter.js';

/**
 * Security alerts (docs/SECURITY.md, S3): signs of an attack or of a change an attacker would
 * want. Each is an Audit Log entry (`security.*`, the "Security alerts" filter; a merchant's own
 * ones show in its log too), a log line, and an email to SECURITY_ALERT_EMAILS. The same alert
 * for the same subject is raised at most once an hour, so a flood is one alert, not a thousand.
 */
export type SecurityAlertKind =
  | 'login_failures'
  | 'login_failures_ip'
  | 'code_locked'
  | 'access_denied'
  | 'live_key_issued'
  | 'bank_account_changed'
  | 'super_admin_granted'
  | 'api_key_ip_blocked'
  | 'maintenance_enabled';

const TITLES: Record<SecurityAlertKind, string> = {
  login_failures: 'Repeated failed sign-ins on one account',
  login_failures_ip: 'Many failed sign-ins from one IP address',
  code_locked: 'An email code was locked after too many wrong tries',
  access_denied: 'A user keeps hitting pages their role does not allow',
  live_key_issued: 'A live API key was issued',
  bank_account_changed: 'A payout bank account was changed',
  super_admin_granted: 'Super Admin access was granted',
  api_key_ip_blocked: 'An API key was used from an address it is not allowed from',
  maintenance_enabled: 'Maintenance mode was switched on: payment processing is paused',
};

/** Thresholds for alerts raised on a count, not on one event. */
const BURSTS = {
  login_failures: { count: 5, windowSec: 15 * 60 },
  login_failures_ip: { count: 20, windowSec: 15 * 60 },
  access_denied: { count: 10, windowSec: 10 * 60 },
} as const satisfies Partial<Record<SecurityAlertKind, { count: number; windowSec: number }>>;

const DEDUPE_SEC = 60 * 60;
const hash = (v: string) => createHash('sha256').update(v).digest('base64url').slice(0, 22);

export interface AlertDetail {
  /** What the alert is about, e.g. a user id or IP (hashed for counting, never stored raw). */
  subject: string;
  /** The merchant concerned: the alert also shows in its own Audit Log. */
  merchantId?: string | null;
  entityType?: string;
  entityId?: string;
  /** Facts for the reader. Scrubbed before they are logged or emailed. */
  facts?: Record<string, string | number | null>;
}

@Injectable()
export class SecurityAlerts {
  private readonly log = new Logger('SecurityAlerts');

  constructor(
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
    private readonly email: EmailService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Counts one event; raises the alert when the count reaches the burst threshold. */
  async count(kind: keyof typeof BURSTS, detail: AlertDetail): Promise<void> {
    const { count, windowSec } = BURSTS[kind];
    const { count: seen } = await this.limiter.hit(`sec:${kind}:${hash(detail.subject)}`, windowSec);
    if (seen === count) await this.raise(kind, { ...detail, facts: { ...detail.facts, events: seen, withinMinutes: windowSec / 60 } });
  }

  /** Raises an alert now (once an hour per kind and subject). Never throws: alerts can't break the action. */
  async raise(kind: SecurityAlertKind, detail: AlertDetail): Promise<void> {
    try {
      const { count } = await this.limiter.hit(`sec-alert:${kind}:${hash(detail.subject)}`, DEDUPE_SEC);
      if (count > 1) return;
      const facts = Object.fromEntries(Object.entries(detail.facts ?? {}).map(([k, v]) => [k, typeof v === 'string' ? redact(v) : v]));
      await this.audit.record({
        actor: null,
        action: `security.${kind}`,
        entityType: detail.entityType,
        entityId: detail.entityId,
        merchantId: detail.merchantId ?? null,
        after: facts,
      });
      const lines = Object.entries(facts).map(([k, v]) => `${k}: ${v ?? '—'}`);
      this.log.warn(`${TITLES[kind]} ${JSON.stringify(facts)}`);
      const link = `${this.env.ADMIN_APP_URL}/audit-log`;
      await Promise.all(this.env.SECURITY_ALERT_EMAILS.map((to) => this.email.sendSecurityAlert(to, TITLES[kind], lines, link).catch(() => undefined)));
    } catch (e) {
      this.log.error(`Could not raise ${kind} alert: ${(e as Error).message}`);
    }
  }
}
