-- Business logo, shown on hosted checkout.
ALTER TABLE "Merchant" ADD COLUMN "logo" BYTEA, ADD COLUMN "logoContentType" TEXT, ADD COLUMN "logoUpdatedAt" TIMESTAMP(3);
