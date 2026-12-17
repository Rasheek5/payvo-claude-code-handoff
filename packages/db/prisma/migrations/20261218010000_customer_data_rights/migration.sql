-- Security S5: find and erase a customer's personal data (Singapore PDPA, India DPDP).
-- Blind indexes so checkout sessions and mandates can be found by email, like payments.
-- Existing rows get theirs from `keys:rotate`.
ALTER TABLE "CheckoutSession" ADD COLUMN "customerEmailHash" TEXT;
CREATE INDEX "CheckoutSession_customerEmailHash_idx" ON "CheckoutSession"("customerEmailHash");

ALTER TABLE "Mandate" ADD COLUMN "customerEmailHash" TEXT;
CREATE INDEX "Mandate_customerEmailHash_idx" ON "Mandate"("customerEmailHash");
-- An ended mandate's customer can be erased.
ALTER TABLE "Mandate" ALTER COLUMN "customerEmail" DROP NOT NULL;
