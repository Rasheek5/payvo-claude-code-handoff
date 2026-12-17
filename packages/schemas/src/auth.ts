import { z } from 'zod';
import { countrySchema } from './common.js';

/** Auth timings — CLAUDE.md / docs/05. Shared by API and UI (countdowns). */
export const OTP_LENGTH = 6;
export const OTP_TTL_SECONDS = 10 * 60;
export const OTP_RESEND_COOLDOWN_SECONDS = 30;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_MAX_SENDS = 5;

export const SETUP_TOKEN_TTL_SECONDS = {
  admin: 48 * 60 * 60,
  merchant: 72 * 60 * 60,
  member: 48 * 60 * 60,
  reset: 15 * 60,
} as const;

export const realmSchema = z.enum(['admin', 'merchant']);
export type Realm = z.infer<typeof realmSchema>;

// ---- Sessions and step-up (docs/SECURITY.md, S2) ----

/** Header the panels send on automatic polling, so it doesn't keep an idle session alive. */
export const BACKGROUND_REQUEST_HEADER = 'x-payvo-background';

/** Step-up codes are verified and resent with otpVerifyBodySchema / otpResendBodySchema. */

/** One signed-in browser, for "Your sessions". `id` is a hash: the cookie value is never shown. */
export interface SessionInfo {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  ip: string | null;
  userAgent: string | null;
  current: boolean;
}

/** admin: staff invite. merchant: a new merchant's owner. member: a teammate joining a merchant. */
export const setupTokenTypeSchema = z.enum(['admin', 'merchant', 'member', 'reset']);
export type SetupTokenType = z.infer<typeof setupTokenTypeSchema>;

/** Setup page steps per context (payvo-setup.html). */
export type SetupStep = 'pw' | '2fa' | 'profile' | 'ok';
export const SETUP_STEPS: Record<SetupTokenType, readonly SetupStep[]> = {
  admin: ['pw', '2fa', 'ok'],
  merchant: ['pw', '2fa', 'profile', 'ok'],
  member: ['pw', '2fa', 'ok'],
  reset: ['pw', 'ok'],
};

// ---- Password policy: 12+ chars, an upper-case letter, a number, a special char ----
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export interface PasswordCheck {
  length: boolean;
  upper: boolean;
  number: boolean;
  special: boolean;
}

export function checkPassword(pw: string): PasswordCheck {
  return {
    length: pw.length >= PASSWORD_MIN_LENGTH,
    upper: /[A-Z]/.test(pw),
    number: /[0-9]/.test(pw),
    special: /[^A-Za-z0-9]/.test(pw),
  };
}

/** 0–4, for the strength meter: one point per rule met. */
export function passwordStrength(pw: string): 0 | 1 | 2 | 3 | 4 {
  return Object.values(checkPassword(pw)).filter(Boolean).length as 0 | 1 | 2 | 3 | 4;
}

export const passwordSchema = z
  .string()
  .max(PASSWORD_MAX_LENGTH, `Password must be at most ${PASSWORD_MAX_LENGTH} characters`)
  .superRefine((pw, ctx) => {
    const c = checkPassword(pw);
    if (!c.length) ctx.addIssue({ code: 'custom', message: `At least ${PASSWORD_MIN_LENGTH} characters` });
    if (!c.upper) ctx.addIssue({ code: 'custom', message: 'At least one upper-case letter' });
    if (!c.number) ctx.addIssue({ code: 'custom', message: 'At least one number' });
    if (!c.special) ctx.addIssue({ code: 'custom', message: 'At least one special character' });
  });

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
export const otpCodeSchema = z.string().regex(/^[0-9]{6}$/, 'Enter the 6-digit code');

export const loginBodySchema = z.object({ email, password: z.string().min(1).max(PASSWORD_MAX_LENGTH) });
export const otpVerifyBodySchema = z.object({ challengeId: z.string().min(1), code: otpCodeSchema });
export const otpResendBodySchema = z.object({ challengeId: z.string().min(1) });
export const forgotBodySchema = z.object({ email });
const name = z.string().trim().min(1, 'Required').max(60);
/** Names are required for invites (validated server-side by token type), ignored for resets. */
export const setupPasswordBodySchema = z.object({
  password: passwordSchema,
  firstName: name.optional(),
  lastName: name.optional(),
});

/** Merchant profile step (payvo-setup.html). */
export const MONTHLY_VOLUMES = ['UNDER_10K', '10K_100K', '100K_500K', '500K_1M', 'OVER_1M'] as const;
export const MONTHLY_VOLUME_LABELS: Record<(typeof MONTHLY_VOLUMES)[number], string> = {
  UNDER_10K: 'Under $10K',
  '10K_100K': '$10K–$100K',
  '100K_500K': '$100K–$500K',
  '500K_1M': '$500K–$1M',
  OVER_1M: 'Over $1M',
};
export const REFERRAL_SOURCES = ['PARTNER', 'SEARCH', 'LINKEDIN', 'EVENT', 'WORD_OF_MOUTH', 'OTHER'] as const;
export const REFERRAL_SOURCE_LABELS: Record<(typeof REFERRAL_SOURCES)[number], string> = {
  PARTNER: 'Partner referral',
  SEARCH: 'Google search',
  LINKEDIN: 'LinkedIn',
  EVENT: 'Conference / event',
  WORD_OF_MOUTH: 'Word of mouth',
  OTHER: 'Other',
};

const optionalText = (max: number) =>
  z.string().trim().max(max).optional().transform((v) => (v ? v : undefined));

export const setupProfileBodySchema = z.object({
  phone: optionalText(32),
  jobTitle: optionalText(120),
  legalName: z.string().trim().min(1, 'Required').max(200),
  country: countrySchema,
  monthlyVolume: z.enum(MONTHLY_VOLUMES),
  referralSource: z.enum(REFERRAL_SOURCES).optional(),
});

export type LoginBody = z.infer<typeof loginBodySchema>;
export type OtpVerifyBody = z.infer<typeof otpVerifyBodySchema>;
export type OtpResendBody = z.infer<typeof otpResendBodySchema>;
export type ForgotBody = z.infer<typeof forgotBodySchema>;
export type SetupPasswordBody = z.infer<typeof setupPasswordBodySchema>;
export type SetupProfileBody = z.infer<typeof setupProfileBodySchema>;

export const emailSchema = email;
