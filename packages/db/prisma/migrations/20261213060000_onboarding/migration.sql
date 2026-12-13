-- Phase 6: merchant onboarding application, KYC files, review decisions.

-- CreateEnum
CREATE TYPE "ReviewDecision" AS ENUM ('APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "MerchantOnboarding" (
    "merchantId" TEXT NOT NULL,
    "business" JSONB NOT NULL DEFAULT '{}',
    "directorsSealed" TEXT,
    "bankSealed" TEXT,
    "plan" JSONB NOT NULL DEFAULT '{}',
    "paymentConfig" JSONB NOT NULL DEFAULT '{}',
    "website" JSONB,
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MerchantOnboarding_pkey" PRIMARY KEY ("merchantId")
);

-- CreateTable
CREATE TABLE "KycFile" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "documentType" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "uploadedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "KycFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MerchantReview" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "decision" "ReviewDecision" NOT NULL,
    "reason" TEXT,
    "reviewerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MerchantReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "KycFile_storageKey_key" ON "KycFile"("storageKey");

-- CreateIndex
CREATE INDEX "KycFile_merchantId_deletedAt_idx" ON "KycFile"("merchantId", "deletedAt");

-- CreateIndex
CREATE INDEX "MerchantReview_merchantId_createdAt_idx" ON "MerchantReview"("merchantId", "createdAt");

-- AddForeignKey
ALTER TABLE "MerchantOnboarding" ADD CONSTRAINT "MerchantOnboarding_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KycFile" ADD CONSTRAINT "KycFile_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MerchantReview" ADD CONSTRAINT "MerchantReview_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

