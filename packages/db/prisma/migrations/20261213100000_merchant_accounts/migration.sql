-- Merchant sub-accounts (owner decision 2026-12-13). Each merchant gets a "Default" account that
-- takes over its existing API keys, payments, checkout sessions, mandates, refunds and payouts.
-- Idempotency keys and payout batches become per account.

CREATE TABLE "MerchantAccount" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "bankAccountId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MerchantAccount_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MerchantAccount_merchantId_createdAt_idx" ON "MerchantAccount"("merchantId", "createdAt");
CREATE UNIQUE INDEX "MerchantAccount_merchantId_name_key" ON "MerchantAccount"("merchantId", "name");
-- Exactly one default account per merchant (the service always creates one with the merchant).
CREATE UNIQUE INDEX "MerchantAccount_one_default" ON "MerchantAccount"("merchantId") WHERE "isDefault";
ALTER TABLE "MerchantAccount" ADD CONSTRAINT "MerchantAccount_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Default accounts: id "acc_<merchantId>" (the platform billing account becomes acc_payvo_platform).
INSERT INTO "MerchantAccount" ("id", "merchantId", "name", "isDefault", "createdAt", "updatedAt")
SELECT 'acc_' || "id", "id", 'Default', true, "createdAt", CURRENT_TIMESTAMP FROM "Merchant";

ALTER TABLE "MerchantApiKey" ADD COLUMN "accountId" TEXT;
ALTER TABLE "Payment" ADD COLUMN "accountId" TEXT;
ALTER TABLE "CheckoutSession" ADD COLUMN "accountId" TEXT;
ALTER TABLE "Refund" ADD COLUMN "accountId" TEXT;
ALTER TABLE "Settlement" ADD COLUMN "accountId" TEXT;
ALTER TABLE "Mandate" ADD COLUMN "accountId" TEXT;
UPDATE "MerchantApiKey" SET "accountId" = 'acc_' || "merchantId";
UPDATE "Payment" SET "accountId" = 'acc_' || "merchantId";
UPDATE "CheckoutSession" SET "accountId" = 'acc_' || "merchantId";
UPDATE "Refund" SET "accountId" = 'acc_' || "merchantId";
UPDATE "Settlement" SET "accountId" = 'acc_' || "merchantId";
UPDATE "Mandate" SET "accountId" = 'acc_' || "merchantId";
ALTER TABLE "MerchantApiKey" ALTER COLUMN "accountId" SET NOT NULL;
ALTER TABLE "Payment" ALTER COLUMN "accountId" SET NOT NULL;
ALTER TABLE "CheckoutSession" ALTER COLUMN "accountId" SET NOT NULL;
ALTER TABLE "Refund" ALTER COLUMN "accountId" SET NOT NULL;
ALTER TABLE "Settlement" ALTER COLUMN "accountId" SET NOT NULL;
ALTER TABLE "Mandate" ALTER COLUMN "accountId" SET NOT NULL;

DROP INDEX "Payment_merchantId_mode_idempotencyKey_key";
DROP INDEX "CheckoutSession_merchantId_mode_idempotencyKey_key";
DROP INDEX "Refund_merchantId_mode_idempotencyKey_key";
DROP INDEX "Settlement_merchantId_mode_currency_cutoffDate_key";
DROP INDEX "Mandate_merchantId_mode_idempotencyKey_key";
CREATE INDEX "Payment_accountId_mode_createdAt_idx" ON "Payment"("accountId", "mode", "createdAt");
CREATE UNIQUE INDEX "Payment_accountId_mode_idempotencyKey_key" ON "Payment"("accountId", "mode", "idempotencyKey");
CREATE UNIQUE INDEX "CheckoutSession_accountId_mode_idempotencyKey_key" ON "CheckoutSession"("accountId", "mode", "idempotencyKey");
CREATE UNIQUE INDEX "Refund_accountId_mode_idempotencyKey_key" ON "Refund"("accountId", "mode", "idempotencyKey");
CREATE UNIQUE INDEX "Settlement_accountId_mode_currency_cutoffDate_key" ON "Settlement"("accountId", "mode", "currency", "cutoffDate");
CREATE UNIQUE INDEX "Mandate_accountId_mode_idempotencyKey_key" ON "Mandate"("accountId", "mode", "idempotencyKey");

ALTER TABLE "MerchantApiKey" ADD CONSTRAINT "MerchantApiKey_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "MerchantAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "MerchantAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CheckoutSession" ADD CONSTRAINT "CheckoutSession_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "MerchantAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "MerchantAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Settlement" ADD CONSTRAINT "Settlement_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "MerchantAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Mandate" ADD CONSTRAINT "Mandate_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "MerchantAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
