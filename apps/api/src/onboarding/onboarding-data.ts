import { Injectable } from '@nestjs/common';
import type { KycFile, MerchantOnboarding } from '@payvo/db';
import {
  KYC_DOCUMENTS,
  STEP_SCHEMAS,
  type BankAccount,
  type Director,
  type KycContentType,
  type KycDocumentType,
  type KycFileView,
  type SavedStep,
  type StepState,
  type WebsiteVerification,
} from '@payvo/schemas';
import { SecretBox } from '../secrets/secret-box.service.js';

/** The two step drafts that hold ID and account numbers are stored encrypted. */
const SEALED_FIELDS = { directors: 'directorsSealed', bank: 'bankSealed' } as const;
export const onboardingContext = (merchantId: string, field: string) => `MerchantOnboarding:${merchantId}:${field}`;

export type Drafts = Partial<Record<SavedStep, Record<string, unknown>>>;

/**
 * Reads and writes the onboarding record's step drafts (decrypting the sealed ones) and works
 * out which steps are complete. Shared by the merchant flow and the admin review.
 */
@Injectable()
export class OnboardingData {
  constructor(private readonly box: SecretBox) {}

  drafts(row: MerchantOnboarding | null): Drafts {
    if (!row) return {};
    const open = (field: keyof typeof SEALED_FIELDS) => {
      const sealed = row[SEALED_FIELDS[field]];
      return sealed ? (JSON.parse(this.box.open(sealed, onboardingContext(row.merchantId, field))) as Record<string, unknown>) : undefined;
    };
    // Steps never saved hold the column default {}: leave them out.
    const json = (v: unknown) => (v && typeof v === 'object' && Object.keys(v).length ? (v as Record<string, unknown>) : undefined);
    const drafts: Drafts = { business: json(row.business), directors: open('directors'), bank: open('bank'), plan: json(row.plan), payments: json(row.paymentConfig) };
    return Object.fromEntries(Object.entries(drafts).filter(([, v]) => v !== undefined));
  }

  /** Prisma data for saving one step's draft. */
  dataFor(merchantId: string, step: SavedStep, draft: Record<string, unknown>) {
    switch (step) {
      case 'directors':
      case 'bank':
        return { [SEALED_FIELDS[step]]: this.box.seal(JSON.stringify(draft), onboardingContext(merchantId, step)) };
      case 'payments':
        return { paymentConfig: draft as object };
      default:
        return { [step]: draft as object };
    }
  }

  stepState(step: SavedStep, draft: Record<string, unknown> | undefined): StepState {
    const r = STEP_SCHEMAS[step].safeParse(draft ?? {}, { error: friendlyIssue });
    return r.success ? { complete: true, issues: [] } : { complete: false, issues: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) };
  }

  documentsState(files: Pick<KycFile, 'documentType'>[]): StepState {
    const have = new Set(files.map((f) => f.documentType));
    const issues = KYC_DOCUMENTS.filter((d) => d.required && !have.has(d.type)).map((d) => ({ path: d.type, message: `Upload your ${d.name}` }));
    return { complete: issues.length === 0, issues };
  }

  websiteState(website: WebsiteVerification | null): StepState {
    return website ? { complete: true, issues: [] } : { complete: false, issues: [{ path: 'url', message: 'Run the website checks' }] };
  }

  /** Parsed (complete) values for the admin review; incomplete drafts give empty lists. */
  directors(drafts: Drafts): Director[] {
    const r = STEP_SCHEMAS.directors.safeParse(drafts.directors ?? {});
    return r.success ? r.data.directors : [];
  }

  bankAccounts(drafts: Drafts): BankAccount[] {
    const r = STEP_SCHEMAS.bank.safeParse(drafts.bank ?? {});
    return r.success ? r.data.accounts : [];
  }
}

/** Plain messages for blank fields and unlisted options (the defaults name types and enum lists). */
function friendlyIssue(issue: { code?: string; input?: unknown }): string | undefined {
  if (issue.input === undefined || issue.input === '') return 'Required';
  if (issue.code === 'invalid_value') return 'Choose one of the options';
  if (issue.code === 'invalid_type') return 'Invalid value';
  return undefined;
}

export const toKycFileView = (f: KycFile): KycFileView => ({
  id: f.id,
  documentType: f.documentType as KycDocumentType,
  fileName: f.fileName,
  contentType: f.contentType as KycContentType,
  size: f.size,
  createdAt: f.createdAt.toISOString(),
});

export const websiteOf = (row: Pick<MerchantOnboarding, 'website'> | null | undefined) => (row?.website as WebsiteVerification | null | undefined) ?? null;
