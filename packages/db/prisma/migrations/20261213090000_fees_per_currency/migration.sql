-- Vendor fees per method AND payment currency (owner decision 2026-12-13). Existing rows keep
-- their currency and now apply to payments in that currency only.
DROP INDEX "VendorFee_vendorId_method_key";
CREATE UNIQUE INDEX "VendorFee_vendorId_method_currency_key" ON "VendorFee"("vendorId", "method", "currency");
