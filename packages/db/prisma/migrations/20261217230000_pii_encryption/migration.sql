-- Customer PII encrypted at rest (docs/SECURITY.md, S3). customerEmail / customerName now hold
-- AES-256-GCM ciphertext written by the API; customerEmailHash is a keyed HMAC of the normalised
-- email (a blind index) so risk rules can count a customer's payments without the plaintext.
-- Existing plaintext rows stay readable; `pnpm --filter @payvo/api pii:encrypt` seals them.
ALTER TABLE "Payment" ADD COLUMN "customerEmailHash" TEXT;
DROP INDEX "Payment_customerEmail_createdAt_idx";
CREATE INDEX "Payment_customerEmailHash_createdAt_idx" ON "Payment"("customerEmailHash", "createdAt");
