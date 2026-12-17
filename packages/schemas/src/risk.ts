import { z } from 'zod';
import { COUNTRY_NAMES, countrySchema, type Country } from './common.js';
import { currencySchema, formatMoney, type Currency } from './money.js';
import { PAYMENT_METHOD_INFO, paymentMethodSchema, type PaymentMethod } from './payment-methods.js';
import type { AdminPaymentView } from './payments.js';

/**
 * Risk rules (Phase 8). A rule matches a new payment when ALL its conditions match. Owner
 * decision 2026-12-13: `review` holds the payment before it reaches a vendor until staff
 * approve or decline it in Confirmations → Payments; `block` fails it at once.
 */

export const RISK_ACTIONS = ['review', 'block'] as const;
export type RiskAction = (typeof RISK_ACTIONS)[number];
export const RISK_ACTION_LABELS: Record<RiskAction, string> = { review: 'Hold for review', block: 'Block' };

/** Held payments at or above this score are shown as high risk. */
export const HIGH_RISK_SCORE = 70;
export const MAX_RISK_SCORE = 100;

const domainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^(?=.{3,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/, 'Enter a domain like mailinator.com');

export const riskConditionSchema = z.discriminatedUnion('type', [
  /** Payment amount at or above `amount` (minor units), in this currency only. */
  z.object({ type: z.literal('amount_at_least'), currency: currencySchema, amount: z.number().int().positive().max(1e13) }).strict(),
  z.object({ type: z.literal('country_in'), countries: z.array(countrySchema).min(1).max(7) }).strict(),
  z.object({ type: z.literal('method_in'), methods: z.array(paymentMethodSchema).min(1).max(7) }).strict(),
  z.object({ type: z.literal('email_domain_in'), domains: z.array(domainSchema).min(1).max(50) }).strict(),
  /** No earlier successful payment from this customer email at this merchant (or no email). */
  z.object({ type: z.literal('new_customer') }).strict(),
  /** This customer email made at least `count` payments (any merchant) in the last `minutes`. */
  z.object({ type: z.literal('velocity'), count: z.number().int().min(2).max(100), minutes: z.number().int().min(1).max(1440) }).strict(),
]);
export type RiskCondition = z.infer<typeof riskConditionSchema>;
export type RiskConditionType = RiskCondition['type'];

export const RISK_CONDITION_LABELS: Record<RiskConditionType, string> = {
  amount_at_least: 'Amount at least',
  country_in: 'Country is',
  method_in: 'Payment method is',
  email_domain_in: 'Customer email domain is',
  new_customer: 'New customer',
  velocity: 'Customer velocity',
};

export const riskRuleInputSchema = z
  .object({
    name: z.string().trim().min(3).max(80),
    action: z.enum(RISK_ACTIONS),
    /** Added to the payment's risk score when the rule matches. */
    score: z.number().int().min(1).max(MAX_RISK_SCORE),
    conditions: z
      .array(riskConditionSchema)
      .min(1, 'Add at least one condition')
      .max(6)
      .refine((cs) => new Set(cs.map((c) => c.type)).size === cs.length, 'Use each condition type once'),
    active: z.boolean().default(true),
  })
  .strict();
export type RiskRuleInput = z.input<typeof riskRuleInputSchema>;

export interface RiskRuleView {
  id: string;
  name: string;
  action: RiskAction;
  score: number;
  conditions: RiskCondition[];
  active: boolean;
  /** Payments this rule matched in the last 30 days. */
  matches30d: number;
  updatedAt: string;
}

/** "Amount at least SGD 5,000.00", "Country is SG, IN", … */
export function describeCondition(c: RiskCondition): string {
  switch (c.type) {
    case 'amount_at_least':
      return `Amount at least ${formatMoney(c.amount, c.currency as Currency)}`;
    case 'country_in':
      return `Country is ${c.countries.map((x: Country) => COUNTRY_NAMES[x]).join(', ')}`;
    case 'method_in':
      return `Method is ${c.methods.map((m: PaymentMethod) => PAYMENT_METHOD_INFO[m].label).join(', ')}`;
    case 'email_domain_in':
      return `Email domain is ${c.domains.join(', ')}`;
    case 'new_customer':
      return 'New customer';
    case 'velocity':
      return `${c.count}+ payments from the same email in ${c.minutes} min`;
  }
}

// ── review queue (Confirmations → Payments) ──

export const RISK_QUEUE_FILTERS = ['pending', 'high_risk', 'approved', 'declined'] as const;
export type RiskQueueFilter = (typeof RISK_QUEUE_FILTERS)[number];
export const riskQueueQuerySchema = z.object({ filter: z.enum(RISK_QUEUE_FILTERS).default('pending') });

export const riskDecisionSchema = z
  .object({
    decision: z.enum(['approve', 'decline']),
    note: z.string().trim().max(500).optional(),
  })
  .strict();
export type RiskDecision = z.infer<typeof riskDecisionSchema>;

export interface RiskQueue {
  stats: { pending: number; highRisk: number; approvedToday: number; declinedToday: number };
  data: AdminPaymentView[];
}

/**
 * Auto-approve (prototype: Confirmations "Auto-approve below $500"). A payment that only Payvo's
 * rules would hold goes straight to its vendor when it is below the limit for its currency.
 * Limits are per currency because Payvo does no FX. Block rules and merchants' own rules still apply.
 */
export const autoApproveSettingsSchema = z
  .object({
    enabled: z.boolean(),
    /** Minor units per currency; a currency without a limit is never auto-approved. */
    limits: z.partialRecord(currencySchema, z.number().int().positive().max(Number.MAX_SAFE_INTEGER)),
  })
  .strict();
export type AutoApproveSettings = z.infer<typeof autoApproveSettingsSchema>;
/** What the review shows as the reviewer of an auto-approved payment. */
export const AUTO_APPROVED_BY = 'Auto-approved';
