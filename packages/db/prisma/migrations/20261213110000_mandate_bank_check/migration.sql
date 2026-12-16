-- Real e-mandates (Razorpay NACH) are approved by the bank later; a background job re-checks them.
ALTER TABLE "Mandate" ADD COLUMN "bankCheckedAt" TIMESTAMP(3);
