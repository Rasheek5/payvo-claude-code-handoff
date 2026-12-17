import { z } from 'zod';
import type { Country } from './common.js';
import { bankAccountsSchema, businessSchema, directorsSchema, type BankAccount, type BusinessDetails, type Director } from './onboarding.js';

/**
 * Merchant panel → Business Profile (owner decision: edits split by risk). Contact details apply
 * at once; the details Payvo verified at onboarding change only through a request Payvo approves
 * (admin → Confirmations → Profile changes).
 */

/** Business fields the merchant changes directly. */
export const CONTACT_FIELDS = ['tradingName', 'businessEmail', 'phonePrefix', 'phone', 'supportEmail'] as const;
export const contactSchema = businessSchema.pick({ tradingName: true, businessEmail: true, phonePrefix: true, phone: true, supportEmail: true });
export type ContactDetails = z.infer<typeof contactSchema>;

/** Business fields Payvo reviews. The country is fixed: it decides currency, vendors and plan. */
export const reviewedBusinessSchema = businessSchema.omit({ tradingName: true, businessEmail: true, phonePrefix: true, phone: true, supportEmail: true, country: true });
export type ReviewedBusiness = z.infer<typeof reviewedBusinessSchema>;

export const PROFILE_SECTIONS = ['business', 'directors', 'bank'] as const;
export type ProfileSection = (typeof PROFILE_SECTIONS)[number];
export const PROFILE_SECTION_LABELS: Record<ProfileSection, string> = {
  business: 'Business details',
  directors: 'Directors & owners',
  bank: 'Settlement accounts',
};

export const profileChangeInputSchema = z.discriminatedUnion('section', [
  z.object({ section: z.literal('business'), data: reviewedBusinessSchema }),
  z.object({ section: z.literal('directors'), data: directorsSchema }),
  z.object({ section: z.literal('bank'), data: bankAccountsSchema }),
]);
export type ProfileChangeInput = z.infer<typeof profileChangeInputSchema>;
/** The proposed values, as stored and shown for review. */
export type ProfileChangeData =
  | { section: 'business'; data: ReviewedBusiness }
  | { section: 'directors'; data: { directors: Director[] } }
  | { section: 'bank'; data: { accounts: BankAccount[] } };

export type ProfileChangeStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn';
export interface ProfileChangeView {
  id: string;
  section: ProfileSection;
  status: ProfileChangeStatus;
  submittedBy: string;
  submittedAt: string;
  /** Merchants see "Payvo support". */
  reviewedBy: string | null;
  reviewedAt: string | null;
  /** Why Payvo did not approve it; shown to the merchant. */
  note: string | null;
}

/** Business logo: PNG or JPG (no SVG: it can carry scripts), shown on hosted checkout. */
export const LOGO_CONTENT_TYPES = ['image/png', 'image/jpeg'] as const;
export type LogoContentType = (typeof LOGO_CONTENT_TYPES)[number];
export const LOGO_MAX_BYTES = 200 * 1024;
/** Where a browser loads a merchant's logo, through each app's /api proxy; `v` busts caches. */
export const logoPath = (merchantId: string, version: number) => `/api/public/merchants/${merchantId}/logo?v=${version}`;

export interface MerchantProfile {
  merchant: { id: string; legalName: string; country: Country; logoUrl: string | null };
  business: Partial<BusinessDetails>;
  directors: Director[];
  accounts: BankAccount[];
  /** ID and account numbers are masked for members who can only view the profile. */
  masked: boolean;
  /** Newest first, the last 20. */
  changes: ProfileChangeView[];
}

/** Admin → Confirmations → Profile changes: the request with the section as it is now. */
export type AdminProfileChange = ProfileChangeView & { merchantId: string; merchantName: string } & (
    | { section: 'business'; before: Partial<ReviewedBusiness>; after: ReviewedBusiness }
    | { section: 'directors'; before: Director[]; after: Director[] }
    | { section: 'bank'; before: BankAccount[]; after: BankAccount[] }
  );

export const profileChangeListQuerySchema = z.object({
  status: z.enum(['pending', 'approved', 'rejected']).default('pending'),
});
export type ProfileChangeListStatus = z.infer<typeof profileChangeListQuerySchema>['status'];
export interface ProfileChangeList {
  stats: { pending: number };
  data: AdminProfileChange[];
}

export const profileChangeDecisionSchema = z
  .object({ decision: z.enum(['approve', 'reject']), note: z.string().trim().max(1000).optional() })
  .refine((d) => d.decision === 'approve' || !!d.note, { message: 'Tell the merchant what to fix', path: ['note'] });
export type ProfileChangeDecision = z.infer<typeof profileChangeDecisionSchema>;

/** Field labels for the reviewed business details, in form order. */
export const REVIEWED_BUSINESS_LABELS: Record<keyof ReviewedBusiness, string> = {
  legalName: 'Legal name',
  registrationNumber: 'Registration number',
  entityType: 'Entity type',
  incorporatedOn: 'Incorporated on',
  industry: 'Industry',
  description: 'Description',
  street: 'Street address',
  city: 'City',
  postalCode: 'Postal code',
  state: 'State / province',
  website: 'Website',
};
