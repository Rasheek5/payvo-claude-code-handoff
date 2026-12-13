import { z } from 'zod';
import { emailSchema } from './auth.js';
import type { MerchantStatus } from './merchants.js';
import { countrySchema, type Country } from './common.js';
import { currencySchema } from './money.js';
import { paymentMethodSchema } from './payment-methods.js';

/**
 * Merchant onboarding (payvo-onboarding.html, docs/05). Seven input steps + review. Every step is
 * autosaved as a lenient *draft*; a step is *complete* when it passes the strict schema. Submit
 * needs every step complete. Option lists are the prototype's; values are stored as shown.
 */

export const ONBOARDING_STEPS = [
  { id: 'business', name: 'Business Details', desc: 'Company info & address' },
  { id: 'directors', name: 'Director / UBO', desc: 'Identity of owners' },
  { id: 'documents', name: 'KYC Documents', desc: 'Upload required files' },
  { id: 'bank', name: 'Bank Accounts', desc: 'Add accounts & set primary' },
  { id: 'plan', name: 'Choose a Plan', desc: 'Select your subscription' },
  { id: 'website', name: 'Website Verification', desc: 'Automated compliance checks' },
  { id: 'payments', name: 'Payment Config', desc: 'Methods & volume' },
  { id: 'review', name: 'Review & Submit', desc: 'Final check before sending' },
] as const;
export type OnboardingStepId = (typeof ONBOARDING_STEPS)[number]['id'];
/** Steps with their own saved data (documents and website have dedicated endpoints). */
export const SAVED_STEPS = ['business', 'directors', 'bank', 'plan', 'payments'] as const;
export type SavedStep = (typeof SAVED_STEPS)[number];
export const savedStepSchema = z.enum(SAVED_STEPS);

// ── option lists (prototype) ──

export const ENTITY_TYPES = ['Private Limited (Pte Ltd)', 'Public Limited (Ltd)', 'Sole Proprietorship', 'Partnership', 'Limited Liability Partnership'] as const;
export const INDUSTRIES = [
  'E-commerce / Retail',
  'Food & Beverage',
  'Travel & Hospitality',
  'SaaS / Software',
  'Education',
  'Healthcare',
  'Financial Services',
  'Logistics',
  'Other',
] as const;
export const PHONE_PREFIXES: Record<Country, string> = { SG: '+65', IN: '+91', MY: '+60', ID: '+62', TH: '+66', PH: '+63', VN: '+84' };
export const NATIONALITIES = ['Singaporean', 'Indian', 'Malaysian', 'Indonesian', 'Thai', 'Filipino', 'Vietnamese', 'British', 'American', 'Australian', 'Other'] as const;
export const ID_TYPES = ['NRIC (Singapore)', 'Passport', 'FIN (Foreign ID)', 'Aadhaar (India)', 'PAN Card (India)', 'MyKad (Malaysia)', 'KTP (Indonesia)', 'Other'] as const;
export const DIRECTOR_ROLES = ['Director', 'CEO', 'CFO', 'COO', 'CTO', 'Founder', 'Shareholder', 'Managing Director', 'Other'] as const;
export const SETTLEMENT_BANKS: Record<string, readonly string[]> = {
  Singapore: ['DBS Bank', 'OCBC Bank', 'UOB', 'Standard Chartered SG', 'HSBC Singapore', 'Maybank SG'],
  India: ['HDFC Bank', 'ICICI Bank', 'State Bank of India', 'Axis Bank'],
  Malaysia: ['Maybank', 'CIMB', 'Public Bank', 'RHB Bank'],
  Indonesia: ['BCA', 'Mandiri', 'BRI', 'BNI'],
  Other: ['Other'],
};
const ALL_BANKS = Object.values(SETTLEMENT_BANKS).flat();
export const PAYMENT_VOLUMES = ['Under $10,000', '$10,000 – $50,000', '$50,000 – $200,000', '$200,000 – $500,000', '$500,000 – $1,000,000', 'Over $1,000,000'] as const;
export const AVERAGE_TRANSACTION_VALUES = ['Under $10', '$10 – $50', '$50 – $200', '$200 – $500', 'Over $500'] as const;
export const ACCEPT_COUNTRIES = ['Singapore only', 'Singapore + India', 'All SEA countries', 'SEA + India', 'Global'] as const;
export const REFUND_WINDOWS = ['No refunds', '7 days', '14 days', '30 days', '60 days', '90 days'] as const;
export const CHARGEBACK_RATES = ['Under 0.5%', '0.5% – 1%', '1% – 2%', 'Over 2%'] as const;
export const CUSTOM_VOLUMES = ['$500K – $1M', '$1M – $5M', '$5M – $20M', 'Over $20M'] as const;
export const CUSTOM_TRANSACTION_SIZES = ['Under $50', '$50 – $500', '$500 – $5,000', 'Over $5,000'] as const;
export const CUSTOM_COUNTRIES = ['All 7 SEA + India', 'Specific countries (list below)', 'Global'] as const;
export const CUSTOM_ACCOUNT_COUNTS = ['20 – 50', '50 – 100', '100 – 500', '500+'] as const;
export const CUSTOM_SPECIAL_METHODS = ['Buy Now Pay Later', 'Crypto payments', 'Multi-currency payouts', 'Real-time settlements', 'Custom reconciliation', 'Dedicated infrastructure'] as const;

// ── plans (prototype step 5; billing arrives in Phase 7) ──

export const PLAN_IDS = ['starter', 'growth', 'business', 'custom'] as const;
export type PlanId = (typeof PLAN_IDS)[number];
export const BILLING_CYCLES = ['monthly', 'annual'] as const;
export type BillingCycle = (typeof BILLING_CYCLES)[number];

export interface PlanInfo {
  id: Exclude<PlanId, 'custom'>;
  name: string;
  /** USD whole dollars. */
  monthly: number;
  annual: number;
  popular: boolean;
  features: { text: string; included: boolean }[];
}
const feat = (text: string, included = true) => ({ text, included });
export const PLANS: PlanInfo[] = [
  {
    id: 'starter',
    name: 'Starter',
    monthly: 99,
    annual: 990,
    popular: false,
    features: [feat('Up to 100,000 transactions'), feat('3 merchant accounts'), feat('UPI, PayNow, Cards'), feat('2 countries'), feat('Email support'), feat('Priority routing', false), feat('Dedicated manager', false)],
  },
  {
    id: 'growth',
    name: 'Growth',
    monthly: 299,
    annual: 2990,
    popular: true,
    features: [feat('Up to 500,000 transactions'), feat('5 merchant accounts'), feat('All payment methods'), feat('5 countries'), feat('Priority routing'), feat('Email + Chat support'), feat('Dedicated manager', false)],
  },
  {
    id: 'business',
    name: 'Business',
    monthly: 799,
    annual: 7990,
    popular: false,
    features: [feat('Unlimited transactions'), feat('20 merchant accounts'), feat('All payment methods'), feat('All 7 countries'), feat('Priority routing'), feat('Priority SLA support'), feat('Dedicated manager')],
  },
];
export const CUSTOM_PLAN_FEATURES = ['Custom transaction volume', 'Negotiated fee rates', 'Custom countries & methods', 'Dedicated account manager', 'Custom SLA & support', 'Enterprise-grade setup'];

// ── step schemas: strict (complete) and draft (autosave) ──

const text = (max: number) => z.string().trim().min(1, 'Required').max(max);
const optionalText = (max: number) => z.string().trim().max(max).optional();
const isoDate = z.iso.date('Use YYYY-MM-DD');
const pastDate = isoDate.refine((d) => new Date(`${d}T00:00:00Z`) < new Date(), 'Must be in the past');
const httpsish = z.url({ protocol: /^https?$/, message: 'Enter a full URL, e.g. https://example.com' }).max(500);

export const businessSchema = z.object({
  legalName: text(200),
  tradingName: optionalText(200),
  registrationNumber: text(50),
  entityType: z.enum(ENTITY_TYPES),
  incorporatedOn: pastDate,
  industry: z.enum(INDUSTRIES),
  description: z.string().trim().min(20, 'Tell us a bit more (at least 20 characters)').max(1000),
  street: text(200),
  city: text(100),
  postalCode: text(20),
  country: countrySchema,
  state: optionalText(100),
  businessEmail: emailSchema,
  phonePrefix: z.enum(Object.values(PHONE_PREFIXES) as [string, ...string[]]),
  phone: z.string().trim().regex(/^[0-9 ()-]{6,20}$/, 'Enter a valid phone number'),
  website: httpsish,
  supportEmail: emailSchema.optional(),
});
export type BusinessDetails = z.infer<typeof businessSchema>;

const ageAtLeast18 = (d: string) => {
  const dob = new Date(`${d}T00:00:00Z`);
  const limit = new Date();
  limit.setUTCFullYear(limit.getUTCFullYear() - 18);
  return dob <= limit;
};
export const directorSchema = z.object({
  /** Client-generated row id (stable across edits). */
  id: z.string().regex(/^[A-Za-z0-9_-]{6,40}$/),
  firstName: text(100),
  lastName: text(100),
  dob: isoDate.refine(ageAtLeast18, 'Directors must be at least 18'),
  nationality: z.enum(NATIONALITIES),
  idType: z.enum(ID_TYPES),
  idNumber: z.string().trim().regex(/^[A-Za-z0-9-]{4,30}$/, 'Letters, digits and dashes only'),
  email: emailSchema,
  ownership: z.number().min(0).max(100).optional(),
  role: z.enum(DIRECTOR_ROLES),
  address: text(300),
  primary: z.boolean(),
});
export type Director = z.infer<typeof directorSchema>;
/** Empty lists are reported by `.min(1)` alone. */
const exactlyOnePrimary = (rows: { primary?: boolean }[]) => rows.length === 0 || rows.filter((r) => r.primary).length === 1;
export const directorsSchema = z.object({
  directors: z.array(directorSchema).min(1, 'Add at least one director or UBO').max(10).refine(exactlyOnePrimary, 'Mark exactly one director as primary'),
});

export const bankAccountSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{6,40}$/),
  holderName: text(200),
  bankName: z.enum(ALL_BANKS as [string, ...string[]]),
  currency: currencySchema,
  accountNumber: z.string().trim().regex(/^[A-Za-z0-9 -]{5,34}$/, 'Enter a valid account number'),
  swift: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{8}([A-Z0-9]{3})?$/, '8 or 11 letters/digits'),
  branchCode: optionalText(20),
  iban: z
    .string()
    .trim()
    .regex(/^[A-Z]{2}[0-9A-Z ]{13,32}$/i, 'Enter a valid IBAN')
    .optional(),
  label: optionalText(100),
  primary: z.boolean(),
});
export type BankAccount = z.infer<typeof bankAccountSchema>;
export const bankAccountsSchema = z.object({
  accounts: z.array(bankAccountSchema).min(1, 'Add a settlement account').max(5).refine(exactlyOnePrimary, 'Mark exactly one account as primary'),
});

export const customPlanSchema = z.object({
  monthlyVolume: z.enum(CUSTOM_VOLUMES),
  averageTransaction: z.enum(CUSTOM_TRANSACTION_SIZES),
  countries: z.enum(CUSTOM_COUNTRIES),
  accounts: z.enum(CUSTOM_ACCOUNT_COUNTS).optional(),
  specialMethods: z.array(z.enum(CUSTOM_SPECIAL_METHODS)).max(CUSTOM_SPECIAL_METHODS.length).default([]),
  notes: optionalText(2000),
});
export type CustomPlan = z.infer<typeof customPlanSchema>;
export const planChoiceSchema = z
  .object({ planId: z.enum(PLAN_IDS), cycle: z.enum(BILLING_CYCLES), custom: customPlanSchema.optional() })
  .refine((p) => p.planId !== 'custom' || p.custom, { message: 'Tell us about your requirements', path: ['custom'] });
export type PlanChoice = z.infer<typeof planChoiceSchema>;

export const paymentConfigSchema = z.object({
  methods: z.array(paymentMethodSchema).min(1, 'Choose at least one payment method'),
  monthlyVolume: z.enum(PAYMENT_VOLUMES),
  averageTransaction: z.enum(AVERAGE_TRANSACTION_VALUES),
  peakCurrency: currencySchema,
  acceptCountries: z.enum(ACCEPT_COUNTRIES),
  refundWindow: z.enum(REFUND_WINDOWS).optional(),
  chargebackRate: z.enum(CHARGEBACK_RATES).optional(),
  notes: optionalText(2000),
});
export type PaymentConfig = z.infer<typeof paymentConfigSchema>;

export const STEP_SCHEMAS = {
  business: businessSchema,
  directors: directorsSchema,
  bank: bankAccountsSchema,
  plan: planChoiceSchema,
  payments: paymentConfigSchema,
} as const satisfies Record<SavedStep, z.ZodType>;

/**
 * Autosave accepts any JSON object up to 64 KB (type checks only happen on completion): a
 * half-typed email must save. The server stores drafts as given and never trusts them later.
 */
export const draftSchema = z
  .record(z.string().max(40), z.unknown())
  .refine((d) => JSON.stringify(d).length <= 64_000, 'Too large');
export const saveStepSchema = z.object({ data: draftSchema }).strict();

// ── KYC documents ──

export const KYC_DOCUMENTS = [
  { type: 'business_registration', name: 'Business Registration Certificate', note: 'ACRA BizFile, Companies House, SSM or equivalent · All pages required', icon: '🏢', group: 'Business Documents', required: true },
  { type: 'memorandum', name: 'Memorandum & Articles of Association', note: 'Constitution document of the company · Upload all pages as one PDF if possible', icon: '📄', group: 'Business Documents', required: true },
  { type: 'bank_statements', name: 'Bank Statements', note: 'Latest 6 months · Upload each month separately or as one merged PDF · Must show company name', icon: '📑', group: 'Business Documents', required: true },
  { type: 'government_id', name: 'Government-Issued Photo ID', note: 'Passport, NRIC, MyKad · Upload front and back as separate files if applicable', icon: '🪪', group: 'Director / UBO Identity', required: true },
  { type: 'selfie', name: 'Selfie with ID', note: 'Director holding their ID document · Must be clear and well-lit · Face and ID number both visible', icon: '🤳', group: 'Director / UBO Identity', required: true },
  { type: 'proof_of_address', name: 'Proof of Address', note: 'Utility bill or bank statement · Dated within 3 months · Must show full name and address', icon: '📮', group: 'Director / UBO Identity', required: true },
  { type: 'financial_statements', name: 'Audited Financial Statements', note: 'Last 1–2 fiscal years · Speeds up approval for accounts expecting over $200K/mo', icon: '📊', group: 'Optional — Speeds Up Approval', required: false },
  { type: 'business_license', name: 'Business / Industry License', note: 'Required for regulated industries: financial services, healthcare, travel, education · Upload all pages', icon: '🏛', group: 'Optional — Speeds Up Approval', required: false },
] as const;
export type KycDocumentType = (typeof KYC_DOCUMENTS)[number]['type'];
export const kycDocumentTypeSchema = z.enum(KYC_DOCUMENTS.map((d) => d.type) as [KycDocumentType, ...KycDocumentType[]]);
export const KYC_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const KYC_MAX_FILES_PER_DOCUMENT = 12;
export const KYC_CONTENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export type KycContentType = (typeof KYC_CONTENT_TYPES)[number];
export const kycFileNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[^/\\\x00-\x1f]+$/, 'Invalid file name');

export interface KycFileView {
  id: string;
  documentType: KycDocumentType;
  fileName: string;
  contentType: KycContentType;
  size: number;
  createdAt: string;
}

// ── website verification ──

export const WEBSITE_CHECKS = [
  { id: 'https', label: 'HTTPS / SSL Certificate' },
  { id: 'privacy', label: 'Privacy Policy page' },
  { id: 'terms', label: 'Terms & Conditions page' },
  { id: 'refund', label: 'Refund / Return Policy' },
  { id: 'contact', label: 'Contact / Support page' },
  { id: 'products', label: 'Products / Services clearly listed' },
] as const;
export type WebsiteCheckId = (typeof WEBSITE_CHECKS)[number]['id'];
/** `manual`: confirmed by the compliance reviewer, not automatically. */
export type WebsiteCheckStatus = 'pass' | 'fail' | 'manual';
export interface WebsiteCheckResult {
  id: WebsiteCheckId;
  status: WebsiteCheckStatus;
  /** Short explanation, e.g. "Found /privacy-policy" or "No link found on the home page". */
  detail: string;
  /** The page found for policy checks. */
  url: string | null;
}
export interface WebsiteVerification {
  url: string;
  checkedAt: string;
  results: WebsiteCheckResult[];
}
export const websiteCheckRequestSchema = z.object({ url: httpsish }).strict();
/** Minimum seconds between two runs for one merchant. */
export const WEBSITE_CHECK_COOLDOWN_SECONDS = 20;

// ── views ──

export interface StepState {
  complete: boolean;
  /** Field problems that keep the step incomplete (path -> message). Empty when complete. */
  issues: { path: string; message: string }[];
}

export interface OnboardingView {
  merchant: { id: string; legalName: string; country: Country; status: MerchantStatus };
  /** Editable unless submitted (PENDING_REVIEW) or APPROVED. */
  editable: boolean;
  drafts: Partial<Record<SavedStep, Record<string, unknown>>>;
  steps: Record<Exclude<OnboardingStepId, 'review'>, StepState>;
  files: KycFileView[];
  website: WebsiteVerification | null;
  submittedAt: string | null;
  /** Application reference shown to the merchant (APP-…). */
  reference: string;
  /** Last decision, if any. */
  review: { decision: 'APPROVED' | 'REJECTED'; reason: string | null; decidedAt: string } | null;
}

export const submitApplicationSchema = z.object({ declaration: z.literal(true, { message: 'Please accept the declaration' }) }).strict();

// ── admin review (Confirmations → Applications) ──

export const APPLICATION_STATUSES = ['PENDING_REVIEW', 'REJECTED', 'APPROVED'] as const satisfies readonly MerchantStatus[];
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];
export const applicationListQuerySchema = z.object({ status: z.enum(APPLICATION_STATUSES).default('PENDING_REVIEW') });
export type ApplicationListQuery = z.infer<typeof applicationListQuerySchema>;

export interface ApplicationSummary {
  merchantId: string;
  reference: string;
  legalName: string;
  country: Country;
  industry: string | null;
  planId: PlanId | null;
  status: ApplicationStatus;
  documents: number;
  websiteIssues: number;
  submittedAt: string | null;
  decidedAt: string | null;
}
export interface ApplicationStats {
  pending: number;
  approvedLast30Days: number;
  rejectedLast30Days: number;
}
export interface ApplicationList {
  stats: ApplicationStats;
  data: ApplicationSummary[];
}

export interface ApplicationDetail {
  merchantId: string;
  reference: string;
  status: MerchantStatus;
  submittedAt: string | null;
  owner: { name: string | null; email: string } | null;
  business: Partial<BusinessDetails>;
  directors: Director[];
  bankAccounts: BankAccount[];
  plan: Partial<PlanChoice>;
  paymentConfig: Partial<PaymentConfig>;
  files: KycFileView[];
  website: WebsiteVerification | null;
  history: { decision: 'APPROVED' | 'REJECTED'; reason: string | null; reviewer: string; decidedAt: string }[];
}

export const applicationDecisionSchema = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('APPROVED') }).strict(),
  z.object({ decision: z.literal('REJECTED'), reason: z.string().trim().min(10, 'Explain what the merchant needs to fix (at least 10 characters)').max(2000) }).strict(),
]);
export type ApplicationDecision = z.infer<typeof applicationDecisionSchema>;

/** "APP-2026-<last 6 of the merchant id>", stable for a merchant. */
export const applicationReference = (merchantId: string, createdAt: Date) => `APP-${createdAt.getUTCFullYear()}-${merchantId.slice(-6).toUpperCase()}`;
