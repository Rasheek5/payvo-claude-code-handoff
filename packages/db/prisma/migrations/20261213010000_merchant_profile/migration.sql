-- AlterTable: merchant profile fields captured on the setup page
ALTER TABLE "Merchant" ADD COLUMN "expectedMonthlyVolume" TEXT,
ADD COLUMN "referralSource" TEXT;
