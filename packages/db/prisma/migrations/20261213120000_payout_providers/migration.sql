-- Payout providers (owner decision 2026-12-13: Finance chooses how each settlement is paid out).
-- No PayoutDefault row for a mode and currency means a manual bank transfer, as before.

-- AlterEnum
ALTER TYPE "SettlementStatus" ADD VALUE 'processing';

-- AlterTable
ALTER TABLE "Settlement" ADD COLUMN     "payoutCheckedAt" TIMESTAMP(3),
ADD COLUMN     "payoutProviderId" TEXT,
ADD COLUMN     "payoutReference" TEXT,
ADD COLUMN     "sentAt" TIMESTAMP(3),
ADD COLUMN     "sentById" TEXT;

-- CreateTable
CREATE TABLE "PayoutProvider" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "adapter" TEXT NOT NULL,
    "mode" "PaymentMode" NOT NULL,
    "currencies" TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "credentialsSealed" TEXT NOT NULL,
    "credentialHint" TEXT,
    "webhookSecretSealed" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayoutProvider_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayoutDefault" (
    "mode" "PaymentMode" NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "providerId" TEXT NOT NULL,

    CONSTRAINT "PayoutDefault_pkey" PRIMARY KEY ("mode","currency")
);

-- CreateIndex
CREATE UNIQUE INDEX "PayoutProvider_name_key" ON "PayoutProvider"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Settlement_payoutProviderId_payoutReference_key" ON "Settlement"("payoutProviderId", "payoutReference");

-- AddForeignKey
ALTER TABLE "PayoutDefault" ADD CONSTRAINT "PayoutDefault_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "PayoutProvider"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Settlement" ADD CONSTRAINT "Settlement_payoutProviderId_fkey" FOREIGN KEY ("payoutProviderId") REFERENCES "PayoutProvider"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

