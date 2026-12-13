-- Phase 7: plans with local-currency prices, subscriptions, invoices, Payvo billing account.

-- CreateEnum
CREATE TYPE "BillingCycle" AS ENUM ('monthly', 'annual');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('active', 'past_due', 'canceled');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('open', 'paid', 'void');

-- CreateEnum
CREATE TYPE "InvoicePaidVia" AS ENUM ('checkout', 'bank_transfer', 'other');

-- AlterTable
ALTER TABLE "Merchant" ADD COLUMN     "isPlatform" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "CheckoutSession" ADD COLUMN     "invoiceId" TEXT;

-- CreateTable
CREATE TABLE "Plan" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "custom" BOOLEAN NOT NULL DEFAULT false,
    "popular" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "features" JSONB NOT NULL DEFAULT '[]',
    "monthlyTransactionLimit" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanPrice" (
    "planId" TEXT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "monthly" BIGINT NOT NULL,
    "annual" BIGINT NOT NULL,

    CONSTRAINT "PlanPrice_pkey" PRIMARY KEY ("planId","currency")
);

-- CreateTable
CREATE TABLE "Subscription" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "cycle" "BillingCycle" NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "amount" BIGINT NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'active',
    "startDate" TIMESTAMP(3) NOT NULL,
    "anchorDay" INTEGER NOT NULL,
    "currentPeriodStart" TIMESTAMP(3),
    "currentPeriodEnd" TIMESTAMP(3),
    "nextBillingAt" TIMESTAMP(3),
    "pastDueAt" TIMESTAMP(3),
    "canceledAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invoice" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "merchantId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'open',
    "currency" CHAR(3) NOT NULL,
    "amount" BIGINT NOT NULL,
    "description" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "paidAt" TIMESTAMP(3),
    "paidVia" "InvoicePaidVia",
    "paymentId" TEXT,
    "paidReference" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "remindersSent" INTEGER NOT NULL DEFAULT 0,
    "issuedEmailAt" TIMESTAMP(3),
    "receiptEmailAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Subscription_merchantId_key" ON "Subscription"("merchantId");

-- CreateIndex
CREATE INDEX "Subscription_status_nextBillingAt_idx" ON "Subscription"("status", "nextBillingAt");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_seq_key" ON "Invoice"("seq");

-- CreateIndex
CREATE INDEX "Invoice_merchantId_issuedAt_idx" ON "Invoice"("merchantId", "issuedAt");

-- CreateIndex
CREATE INDEX "Invoice_status_dueAt_idx" ON "Invoice"("status", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_subscriptionId_periodStart_key" ON "Invoice"("subscriptionId", "periodStart");

-- CreateIndex
CREATE INDEX "CheckoutSession_invoiceId_idx" ON "CheckoutSession"("invoiceId");

-- AddForeignKey
ALTER TABLE "CheckoutSession" ADD CONSTRAINT "CheckoutSession_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanPrice" ADD CONSTRAINT "PlanPrice_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Payvo's own billing account: owns the checkout sessions that collect invoices.
INSERT INTO "Merchant" ("id", "legalName", "country", "status", "isPlatform", "updatedAt") VALUES ('payvo_platform', 'Payvo', 'SG', 'APPROVED', true, CURRENT_TIMESTAMP);

-- Standard plans (docs/01). Local prices are PLACEHOLDERS converted from the USD list price;
-- the owner sets the real ones in Admin -> Subscriptions -> Edit Plan.
INSERT INTO "Plan" ("id", "name", "popular", "features", "monthlyTransactionLimit", "sortOrder", "updatedAt") VALUES ('starter', 'Starter', false, '[{"text": "Up to 100,000 transactions", "included": true}, {"text": "3 merchant accounts", "included": true}, {"text": "UPI, PayNow, Cards", "included": true}, {"text": "2 countries", "included": true}, {"text": "Email support", "included": true}, {"text": "Priority routing", "included": false}, {"text": "Dedicated manager", "included": false}]', 100000, 1, CURRENT_TIMESTAMP);
INSERT INTO "Plan" ("id", "name", "popular", "features", "monthlyTransactionLimit", "sortOrder", "updatedAt") VALUES ('growth', 'Growth', true, '[{"text": "Up to 500,000 transactions", "included": true}, {"text": "5 merchant accounts", "included": true}, {"text": "All payment methods", "included": true}, {"text": "5 countries", "included": true}, {"text": "Priority routing", "included": true}, {"text": "Email + Chat support", "included": true}, {"text": "Dedicated manager", "included": false}]', 500000, 2, CURRENT_TIMESTAMP);
INSERT INTO "Plan" ("id", "name", "popular", "features", "monthlyTransactionLimit", "sortOrder", "updatedAt") VALUES ('business', 'Business', false, '[{"text": "Unlimited transactions", "included": true}, {"text": "20 merchant accounts", "included": true}, {"text": "All payment methods", "included": true}, {"text": "All 7 countries", "included": true}, {"text": "Priority routing", "included": true}, {"text": "Priority SLA support", "included": true}, {"text": "Dedicated manager", "included": true}]', NULL, 3, CURRENT_TIMESTAMP);
INSERT INTO "PlanPrice" ("planId", "currency", "monthly", "annual") VALUES
  ('starter', 'SGD', 12900, 129000),
  ('growth', 'SGD', 39900, 399000),
  ('business', 'SGD', 104900, 1049000),
  ('starter', 'MYR', 44900, 449000),
  ('growth', 'MYR', 134900, 1349000),
  ('business', 'MYR', 359900, 3599000),
  ('starter', 'INR', 799900, 7999000),
  ('growth', 'INR', 2499900, 24999000),
  ('business', 'INR', 6699900, 66999000),
  ('starter', 'IDR', 159000000, 1590000000),
  ('growth', 'IDR', 479000000, 4790000000),
  ('business', 'IDR', 1279000000, 12790000000),
  ('starter', 'THB', 349000, 3490000),
  ('growth', 'THB', 1049000, 10490000),
  ('business', 'THB', 2799000, 27990000),
  ('starter', 'PHP', 569000, 5690000),
  ('growth', 'PHP', 1699000, 16990000),
  ('business', 'PHP', 4549000, 45490000),
  ('starter', 'VND', 2490000, 24900000),
  ('growth', 'VND', 7490000, 74900000),
  ('business', 'VND', 19990000, 199900000);
