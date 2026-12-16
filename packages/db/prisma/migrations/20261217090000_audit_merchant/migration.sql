-- Audit entries name the merchant they concern, so each merchant sees its own Audit Log.
ALTER TABLE "AuditLog" ADD COLUMN "merchantId" TEXT;
CREATE INDEX "AuditLog_merchantId_id_idx" ON "AuditLog"("merchantId", "id");

-- Backfill existing entries. The log is append-only, so lift the guard for this one migration.
ALTER TABLE "AuditLog" DISABLE TRIGGER "AuditLog_no_update_delete";

-- Anything a merchant's own user did.
UPDATE "AuditLog" a SET "merchantId" = u."merchantId"
  FROM "MerchantUser" u
  WHERE a."actorType" = 'MERCHANT_USER' AND a."actorId" = u."id";

-- Staff inviting the merchant and deciding its application (not staff reading it).
UPDATE "AuditLog" SET "merchantId" = "entityId"
  WHERE "merchantId" IS NULL AND "entityType" = 'Merchant'
    AND "action" IN ('merchant.invite', 'merchant.application.approved', 'merchant.application.rejected');

-- Changes to things the merchant owns.
UPDATE "AuditLog" a SET "merchantId" = e."merchantId" FROM "MerchantApiKey" e
  WHERE a."merchantId" IS NULL AND a."entityType" = 'MerchantApiKey' AND a."entityId" = e."id";
UPDATE "AuditLog" a SET "merchantId" = e."merchantId" FROM "MerchantAccount" e
  WHERE a."merchantId" IS NULL AND a."entityType" = 'MerchantAccount' AND a."entityId" = e."id";
UPDATE "AuditLog" a SET "merchantId" = e."merchantId" FROM "WebhookEndpoint" e
  WHERE a."merchantId" IS NULL AND a."entityType" = 'WebhookEndpoint' AND a."entityId" = e."id";
UPDATE "AuditLog" a SET "merchantId" = e."merchantId" FROM "WebhookDelivery" e
  WHERE a."merchantId" IS NULL AND a."entityType" = 'WebhookDelivery' AND a."entityId" = e."id";
UPDATE "AuditLog" a SET "merchantId" = e."merchantId" FROM "Refund" e
  WHERE a."merchantId" IS NULL AND a."entityType" = 'Refund' AND a."entityId" = e."id";
UPDATE "AuditLog" a SET "merchantId" = e."merchantId" FROM "Mandate" e
  WHERE a."merchantId" IS NULL AND a."entityType" = 'Mandate' AND a."entityId" = e."id";
UPDATE "AuditLog" a SET "merchantId" = e."merchantId" FROM "Invoice" e
  WHERE a."merchantId" IS NULL AND a."entityType" = 'Invoice' AND a."entityId" = e."id";
UPDATE "AuditLog" a SET "merchantId" = e."merchantId" FROM "Subscription" e
  WHERE a."merchantId" IS NULL AND a."entityType" = 'Subscription' AND a."entityId" = e."id";
UPDATE "AuditLog" a SET "merchantId" = e."merchantId" FROM "Payment" e
  WHERE a."merchantId" IS NULL AND a."entityType" = 'Payment' AND a."entityId" = e."id"
    AND a."action" LIKE 'payment.review_%';
UPDATE "AuditLog" a SET "merchantId" = e."merchantId" FROM "Settlement" e
  WHERE a."merchantId" IS NULL AND a."entityType" = 'Settlement' AND a."entityId" = e."id"
    AND a."action" IN ('settlement.sent', 'settlement.paid', 'settlement.failed');

ALTER TABLE "AuditLog" ENABLE TRIGGER "AuditLog_no_update_delete";
