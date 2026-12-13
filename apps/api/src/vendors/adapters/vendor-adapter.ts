import type { CredentialType, VendorAdapterId } from '@payvo/schemas';

export interface AdapterCredential {
  type: CredentialType;
  keyId: string;
  secret: string;
}

export interface CredentialCheckResult {
  ok: boolean;
  httpStatus: number | null;
  latencyMs: number | null;
  /** Human-readable reason; never contains secrets. */
  error: string | null;
}

export interface WebhookSignatureInput {
  rawBody: string;
  headers: Record<string, string | undefined>;
  secret: string;
  now: Date;
}

/**
 * One implementation per vendor (docs/04). Phase 3 covers credentials and webhook signatures;
 * Phase 4 adds createPayment, capture, refund, getStatus and parseWebhook.
 */
export interface VendorAdapter {
  readonly id: VendorAdapterId;
  /** Rejects obviously wrong keys before they're stored (e.g. a test key saved as live). Null = looks valid. */
  validateFormat(cred: Pick<AdapterCredential, 'type' | 'keyId' | 'secret'>): string | null;
  /** Calls a cheap authenticated endpoint to prove the credentials work. */
  checkCredentials(cred: AdapterCredential): Promise<CredentialCheckResult>;
  verifyWebhookSignature(input: WebhookSignatureInput): boolean;
}
