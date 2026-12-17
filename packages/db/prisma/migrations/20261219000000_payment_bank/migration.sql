-- Direct payments' next action: fpx / netbanking need the customer's bank when the payment's
-- next step is built (POST and GET /v1/payments), not only in the request that created it.
ALTER TABLE "Payment" ADD COLUMN "bank" TEXT;
