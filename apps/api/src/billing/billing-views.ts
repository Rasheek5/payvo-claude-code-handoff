import type { Invoice, Merchant, Plan, PlanPrice, Subscription } from '@payvo/db';
import {
  invoiceNumber,
  type Country,
  type Currency,
  type InvoiceView,
  type PlanFeature,
  type PlanView,
  type SubscriptionView,
} from '@payvo/schemas';

/** Payvo's own billing account (seeded by the billing migration). */
export const PLATFORM_MERCHANT_ID = 'payvo_platform';
/** Its default account (created by the merchant_accounts migration as `acc_<merchantId>`). */
export const PLATFORM_ACCOUNT_ID = 'acc_payvo_platform';

/** Hosted invoice page. */
export const invoiceUrl = (checkoutAppUrl: string, id: string) => `${checkoutAppUrl.replace(/\/$/, '')}/i/${id}`;

/** Invoices past their due date that are still unpaid. */
export const isOverdue = (i: Pick<Invoice, 'status' | 'dueAt'>, now: Date) => i.status === 'open' && i.dueAt < now;

export const planFeatures = (p: Pick<Plan, 'features'>) => p.features as unknown as PlanFeature[];

export function toPlanView(p: Plan & { prices: PlanPrice[] }, subscribers: number): PlanView {
  return {
    id: p.id,
    name: p.name,
    custom: p.custom,
    popular: p.popular,
    active: p.active,
    features: planFeatures(p),
    monthlyTransactionLimit: p.monthlyTransactionLimit,
    prices: Object.fromEntries(p.prices.map((x) => [x.currency, { monthly: Number(x.monthly), annual: Number(x.annual) }])),
    subscribers,
  };
}

export type SubscriptionRow = Subscription & {
  merchant: Pick<Merchant, 'id' | 'legalName' | 'country'>;
  plan: Pick<Plan, 'id' | 'name' | 'custom'>;
};

export function toSubscriptionView(s: SubscriptionRow, openInvoices: number): SubscriptionView {
  return {
    id: s.id,
    merchant: { id: s.merchant.id, legalName: s.merchant.legalName, country: s.merchant.country as Country },
    plan: { id: s.plan.id, name: s.plan.name, custom: s.plan.custom },
    cycle: s.cycle,
    currency: s.currency as Currency,
    amount: Number(s.amount),
    status: s.status,
    startDate: s.startDate.toISOString(),
    currentPeriodStart: s.currentPeriodStart?.toISOString() ?? null,
    currentPeriodEnd: s.currentPeriodEnd?.toISOString() ?? null,
    nextBillingAt: s.nextBillingAt?.toISOString() ?? null,
    pastDueAt: s.pastDueAt?.toISOString() ?? null,
    canceledAt: s.canceledAt?.toISOString() ?? null,
    openInvoices,
    createdAt: s.createdAt.toISOString(),
  };
}

export type InvoiceRow = Invoice & { merchant: Pick<Merchant, 'id' | 'legalName'> };

export function toInvoiceView(i: InvoiceRow, now: Date, checkoutAppUrl: string): InvoiceView {
  return {
    id: i.id,
    number: invoiceNumber(i.seq, i.issuedAt),
    merchant: { id: i.merchant.id, legalName: i.merchant.legalName },
    subscriptionId: i.subscriptionId,
    status: i.status,
    overdue: isOverdue(i, now),
    currency: i.currency as Currency,
    amount: Number(i.amount),
    description: i.description,
    periodStart: i.periodStart.toISOString(),
    periodEnd: i.periodEnd.toISOString(),
    issuedAt: i.issuedAt.toISOString(),
    dueAt: i.dueAt.toISOString(),
    paidAt: i.paidAt?.toISOString() ?? null,
    paidVia: i.paidVia,
    paidReference: i.paidReference,
    voidedAt: i.voidedAt?.toISOString() ?? null,
    voidReason: i.voidReason,
    remindersSent: i.remindersSent,
    url: invoiceUrl(checkoutAppUrl, i.id),
  };
}
