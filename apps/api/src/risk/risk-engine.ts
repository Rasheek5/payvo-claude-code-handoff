import { Injectable } from '@nestjs/common';
import type { RiskAction as DbRiskAction } from '@payvo/db';
import { AUTO_APPROVED_BY, MAX_RISK_SCORE, riskConditionSchema, type RiskCondition } from '@payvo/schemas';
import { z } from 'zod';
import { Clock } from '../common/clock.js';
import { PrismaService, type Db } from '../prisma/prisma.service.js';
import { isBelowLimit, readAutoApprove } from './auto-approve.js';

/** What a new payment looks like to the rules. */
export interface RiskSubject {
  merchantId: string;
  mode: 'test' | 'live';
  amount: bigint;
  currency: string;
  country: string;
  method: string;
  customerEmail: string | null;
}

/** Stored on the payment when at least one rule matched. */
export interface RiskOutcome {
  riskScore: number;
  riskAction: DbRiskAction;
  riskRuleIds: string[];
  riskRuleNames: string[];
  riskNewCustomer: boolean;
  /** Held by the merchant's own rules alone, so its team may approve it. */
  reviewByMerchant: boolean;
  /** Set when auto-approve let a hold through: the payment goes on to its vendor at once. */
  reviewStatus?: 'approved';
  reviewedByName?: string;
  reviewedAt?: Date;
  reviewNote?: string;
}

const conditionsSchema = z.array(riskConditionSchema);
const emailDomain = (email: string) => email.slice(email.lastIndexOf('@') + 1).toLowerCase();

/**
 * Evaluates active risk rules (Payvo's, plus the paying merchant's own) against a payment before
 * it is stored. A rule matches when all
 * of its conditions do; matched scores add up (capped at 100). Any matching `block` rule
 * blocks; otherwise any matching `review` rule holds the payment for review.
 *
 * Customer history is only looked up when a rule needs it, so payments with no rules pay no
 * extra queries.
 */
@Injectable()
export class RiskEngine {
  constructor(
    private readonly clock: Clock,
    private readonly prisma: PrismaService,
  ) {}

  async evaluate(db: Db, subject: RiskSubject): Promise<RiskOutcome | null> {
    const rules = await db.riskRule.findMany({
      where: { active: true, OR: [{ merchantId: null }, { merchantId: subject.merchantId }] },
      orderBy: { createdAt: 'asc' },
    });
    if (!rules.length) return null;

    // Customer emails are encrypted: history is matched on the blind index.
    const emailHash = subject.customerEmail ? this.prisma.pii.emailHash(subject.customerEmail) : null;
    const history = new CustomerHistory(db, subject, emailHash, this.clock.now());
    const matched: typeof rules = [];
    for (const rule of rules) {
      const conditions = conditionsSchema.safeParse(rule.conditions);
      // A rule stored by an older version that no longer parses is skipped, never applied loosely.
      if (!conditions.success) continue;
      if (await allMatch(conditions.data, subject, history)) matched.push(rule);
    }
    if (!matched.length) return null;

    const riskAction = matched.some((r) => r.action === 'block') ? 'block' : 'review';
    const outcome: RiskOutcome = {
      riskScore: Math.min(MAX_RISK_SCORE, matched.reduce((sum, r) => sum + r.score, 0)),
      riskAction,
      riskRuleIds: matched.map((r) => r.id),
      riskRuleNames: matched.map((r) => r.name),
      riskNewCustomer: await history.isNewCustomer(),
      reviewByMerchant: matched.every((r) => r.merchantId !== null),
    };
    // Payvo's auto-approve covers holds from Payvo's rules only: a merchant's own rule still holds.
    const payvoOnly = matched.every((r) => r.merchantId === null);
    if (riskAction === 'review' && payvoOnly && isBelowLimit(await readAutoApprove(db), subject.currency, subject.amount)) {
      Object.assign(outcome, { reviewStatus: 'approved', reviewedByName: AUTO_APPROVED_BY, reviewedAt: this.clock.now(), reviewNote: 'Below the auto-approve limit' });
    }
    return outcome;
  }
}

async function allMatch(conditions: RiskCondition[], s: RiskSubject, history: CustomerHistory): Promise<boolean> {
  for (const c of conditions) if (!(await matches(c, s, history))) return false;
  return true;
}

async function matches(c: RiskCondition, s: RiskSubject, history: CustomerHistory): Promise<boolean> {
  switch (c.type) {
    case 'amount_at_least':
      return s.currency === c.currency && s.amount >= BigInt(c.amount);
    case 'country_in':
      return (c.countries as string[]).includes(s.country);
    case 'method_in':
      return (c.methods as string[]).includes(s.method);
    case 'email_domain_in':
      return s.customerEmail !== null && c.domains.includes(emailDomain(s.customerEmail));
    case 'new_customer':
      return history.isNewCustomer();
    case 'velocity':
      // This payment counts too: "N payments in M minutes" includes the one being made.
      return s.customerEmail !== null && (await history.recentPayments(c.minutes)) + 1 >= c.count;
  }
}

/** Lazily loaded, memoised facts about the paying customer. */
class CustomerHistory {
  private newCustomer?: Promise<boolean>;
  private readonly recent = new Map<number, Promise<number>>();

  constructor(
    private readonly db: Db,
    private readonly s: RiskSubject,
    private readonly emailHash: string | null,
    private readonly now: Date,
  ) {}

  /** No email counts as new: nothing ties the payment to an earlier one. */
  isNewCustomer(): Promise<boolean> {
    const customerEmailHash = this.emailHash;
    if (!customerEmailHash) return Promise.resolve(true);
    this.newCustomer ??= this.db.payment
      .count({ where: { merchantId: this.s.merchantId, mode: this.s.mode, customerEmailHash, status: 'succeeded' } })
      .then((n) => n === 0);
    return this.newCustomer;
  }

  /** Payments from this email at any merchant (same mode) in the last `minutes`. */
  recentPayments(minutes: number): Promise<number> {
    let count = this.recent.get(minutes);
    if (!count) {
      const since = new Date(this.now.getTime() - minutes * 60_000);
      count = this.db.payment.count({ where: { mode: this.s.mode, customerEmailHash: this.emailHash, createdAt: { gte: since } } });
      this.recent.set(minutes, count);
    }
    return count;
  }
}
