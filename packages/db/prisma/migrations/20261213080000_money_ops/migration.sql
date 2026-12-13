-- CreateEnum
CREATE TYPE "RiskAction" AS ENUM ('review', 'block');

-- CreateEnum
CREATE TYPE "RiskReviewStatus" AS ENUM ('pending', 'approved', 'declined');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('pending', 'succeeded', 'failed');

-- CreateEnum
CREATE TYPE "SettlementStatus" AS ENUM ('pending', 'paid', 'failed');

-- CreateEnum
CREATE TYPE "MandateStatus" AS ENUM ('pending', 'active', 'failed', 'canceled', 'expired');

-- AlterEnum
ALTER TYPE "PaymentStatus" ADD VALUE 'in_review';

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "amountRefunded" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "mandateId" TEXT,
ADD COLUMN     "reviewNote" TEXT,
ADD COLUMN     "reviewStatus" "RiskReviewStatus",
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedById" TEXT,
ADD COLUMN     "reviewedByName" TEXT,
ADD COLUMN     "riskAction" "RiskAction",
ADD COLUMN     "riskNewCustomer" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "riskRuleIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "riskRuleNames" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "riskScore" INTEGER,
ADD COLUMN     "settlementId" TEXT,
ADD COLUMN     "succeededAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "RiskRule" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "action" "RiskAction" NOT NULL,
    "score" INTEGER NOT NULL,
    "conditions" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "updatedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RiskRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Refund" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "mode" "PaymentMode" NOT NULL,
    "paymentId" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "status" "RefundStatus" NOT NULL DEFAULT 'pending',
    "reason" TEXT NOT NULL,
    "note" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "vendorId" TEXT,
    "vendorCredentialId" TEXT,
    "vendorReference" TEXT,
    "failureCode" TEXT,
    "failureMessage" TEXT,
    "idempotencyKey" TEXT,
    "requestHash" TEXT,
    "createdByKeyId" TEXT,
    "createdByAdminId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3),
    "succeededAt" TIMESTAMP(3),
    "settlementId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Refund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Settlement" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "mode" "PaymentMode" NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "status" "SettlementStatus" NOT NULL DEFAULT 'pending',
    "cutoffDate" DATE NOT NULL,
    "gross" BIGINT NOT NULL,
    "refunds" BIGINT NOT NULL,
    "fees" BIGINT NOT NULL,
    "net" BIGINT NOT NULL,
    "paymentCount" INTEGER NOT NULL,
    "refundCount" INTEGER NOT NULL,
    "bankSealed" TEXT,
    "bankName" TEXT,
    "bankHolder" TEXT,
    "bankLast4" TEXT,
    "paidAt" TIMESTAMP(3),
    "paidReference" TEXT,
    "paidById" TEXT,
    "failedAt" TIMESTAMP(3),
    "failureReason" TEXT,
    "paidEmailAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Settlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Mandate" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "mode" "PaymentMode" NOT NULL,
    "method" TEXT NOT NULL,
    "status" "MandateStatus" NOT NULL DEFAULT 'pending',
    "currency" CHAR(3) NOT NULL,
    "maxAmount" BIGINT NOT NULL,
    "frequency" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "description" TEXT,
    "customerEmail" TEXT NOT NULL,
    "customerName" TEXT,
    "validUntil" DATE,
    "returnUrl" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "vendorId" TEXT,
    "vendorCredentialId" TEXT,
    "vendorReference" TEXT,
    "bank" TEXT,
    "failureCode" TEXT,
    "failureMessage" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "authoriseBy" TIMESTAMP(3) NOT NULL,
    "activatedAt" TIMESTAMP(3),
    "canceledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Mandate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Refund_paymentId_idx" ON "Refund"("paymentId");

-- CreateIndex
CREATE INDEX "Refund_status_nextAttemptAt_idx" ON "Refund"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "Refund_merchantId_mode_currency_status_succeededAt_idx" ON "Refund"("merchantId", "mode", "currency", "status", "succeededAt");

-- CreateIndex
CREATE INDEX "Refund_createdAt_idx" ON "Refund"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Refund_merchantId_mode_idempotencyKey_key" ON "Refund"("merchantId", "mode", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "Refund_vendorId_vendorReference_key" ON "Refund"("vendorId", "vendorReference");

-- CreateIndex
CREATE INDEX "Settlement_status_createdAt_idx" ON "Settlement"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Settlement_merchantId_mode_currency_cutoffDate_key" ON "Settlement"("merchantId", "mode", "currency", "cutoffDate");

-- CreateIndex
CREATE INDEX "Mandate_status_authoriseBy_idx" ON "Mandate"("status", "authoriseBy");

-- CreateIndex
CREATE INDEX "Mandate_createdAt_idx" ON "Mandate"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Mandate_merchantId_mode_idempotencyKey_key" ON "Mandate"("merchantId", "mode", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "Mandate_vendorId_vendorReference_key" ON "Mandate"("vendorId", "vendorReference");

-- CreateIndex
CREATE INDEX "Payment_mode_createdAt_idx" ON "Payment"("mode", "createdAt");

-- CreateIndex
CREATE INDEX "Payment_customerEmail_createdAt_idx" ON "Payment"("customerEmail", "createdAt");

-- CreateIndex
CREATE INDEX "Payment_reviewStatus_idx" ON "Payment"("reviewStatus");

-- CreateIndex
CREATE INDEX "Payment_merchantId_mode_currency_status_succeededAt_idx" ON "Payment"("merchantId", "mode", "currency", "status", "succeededAt");

-- CreateIndex
CREATE INDEX "Payment_mandateId_idx" ON "Payment"("mandateId");

-- CreateIndex
CREATE INDEX "Payment_settlementId_idx" ON "Payment"("settlementId");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_mandateId_fkey" FOREIGN KEY ("mandateId") REFERENCES "Mandate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "Settlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "Settlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Settlement" ADD CONSTRAINT "Settlement_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Mandate" ADD CONSTRAINT "Mandate_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Mandate" ADD CONSTRAINT "Mandate_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Settlement cut-offs need the success time of payments made before this migration.
UPDATE "Payment" SET "succeededAt" = "updatedAt" WHERE "status" = 'succeeded';

-- Money invariants the application also checks.
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_amountRefunded_check" CHECK ("amountRefunded" >= 0 AND "amountRefunded" <= "amount");
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_amount_check" CHECK ("amount" > 0);
ALTER TABLE "Mandate" ADD CONSTRAINT "Mandate_maxAmount_check" CHECK ("maxAmount" > 0);
ALTER TABLE "Settlement" ADD CONSTRAINT "Settlement_net_check" CHECK ("net" > 0);
