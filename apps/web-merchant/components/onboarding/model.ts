import {
  COUNTRY_CURRENCY,
  PHONE_PREFIXES,
  type BankAccount,
  type BusinessDetails,
  type Country,
  type CustomPlan,
  type Director,
  type OnboardingStepId,
  type OnboardingView,
  type PaymentConfig,
  type PlanChoice,
} from '@payvo/schemas';

/**
 * Client-side drafts: what the form holds while the merchant types. Values stay loose (strings,
 * empty allowed) and are autosaved as-is; the API decides completeness with the strict schemas.
 */
type Loose<T> = {
  [K in keyof T]?: T[K] extends number | undefined
    ? number | ''
    : T[K] extends string | undefined
      ? string
      : T[K];
};

export type BusinessDraft = Loose<BusinessDetails>;
export type DirectorDraft = Loose<Director> & { id: string; primary: boolean };
export type BankDraft = Loose<BankAccount> & { id: string; primary: boolean };
export type PlanDraft = Partial<Omit<PlanChoice, 'custom'>> & {
  custom?: Loose<CustomPlan> & { specialMethods?: string[] };
};
export type PaymentsDraft = Loose<Omit<PaymentConfig, 'methods'>> & { methods?: string[] };

export interface Drafts {
  business: BusinessDraft;
  directors: { directors: DirectorDraft[] };
  bank: { accounts: BankDraft[] };
  plan: PlanDraft;
  payments: PaymentsDraft;
}
export type DraftStep = keyof Drafts;
export type InputStep = Exclude<OnboardingStepId, 'review'>;

/** Field path -> message, as the API reports incomplete steps. */
export type Errors = Record<string, string>;

const rowId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;

export const newDirector = (primary: boolean): DirectorDraft => ({
  id: rowId('dir'),
  primary,
  role: primary ? 'Director' : '',
});
export const newBankAccount = (primary: boolean, country: Country): BankDraft => ({
  id: rowId('bank'),
  primary,
  currency: COUNTRY_CURRENCY[country],
});

/** Saved drafts, with sensible starting values for steps the merchant has not touched. */
export function initialDrafts(view: OnboardingView): Drafts {
  const d = view.drafts as Partial<Drafts>;
  const country = view.merchant.country;
  const directors = d.directors?.directors?.length
    ? d.directors
    : { directors: [newDirector(true)] };
  const bank = d.bank?.accounts?.length ? d.bank : { accounts: [newBankAccount(true, country)] };
  return {
    business: d.business ?? {
      legalName: view.merchant.legalName,
      country,
      phonePrefix: PHONE_PREFIXES[country],
    },
    directors,
    bank,
    plan: d.plan ?? { planId: 'growth', cycle: 'monthly' },
    payments: d.payments ?? { methods: [], peakCurrency: COUNTRY_CURRENCY[country] },
  };
}

export function errorsOf(view: OnboardingView, step: InputStep): Errors {
  const out: Errors = {};
  for (const i of view.steps[step].issues) out[i.path] ??= i.message;
  return out;
}

/** Errors under `prefix.` with the prefix removed (e.g. one director's fields). */
export function nested(errors: Errors, prefix: string): Errors {
  const out: Errors = {};
  for (const [k, v] of Object.entries(errors))
    if (k.startsWith(`${prefix}.`)) out[k.slice(prefix.length + 1)] = v;
  return out;
}

export const formatFileSize = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

export const maskTail = (v: string | undefined, keep = 4) =>
  v ? `${'•'.repeat(Math.max(0, Math.min(6, v.length - keep)))}${v.slice(-keep)}` : '—';

export const hostOf = (url: string | undefined) => {
  try {
    return url ? new URL(url).host : '—';
  } catch {
    return url ?? '—';
  }
};

/** Drops blank values before saving, so an empty optional field is "not given", not invalid. */
export function compact<T>(value: T): T {
  if (Array.isArray(value)) return value.map(compact) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === '' || v === undefined || v === null) continue;
      out[k] = compact(v);
    }
    return out as T;
  }
  return value;
}
