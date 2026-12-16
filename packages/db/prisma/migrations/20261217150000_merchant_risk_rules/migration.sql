-- Merchants write their own risk rules; payments held only by them are the merchant's to approve.
ALTER TABLE "RiskRule" ADD COLUMN "merchantId" TEXT;
CREATE INDEX "RiskRule_merchantId_idx" ON "RiskRule"("merchantId");
ALTER TABLE "Payment" ADD COLUMN "reviewByMerchant" BOOLEAN NOT NULL DEFAULT false;
