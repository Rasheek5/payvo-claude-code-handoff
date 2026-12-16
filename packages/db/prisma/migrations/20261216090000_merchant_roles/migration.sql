-- Custom merchant roles (owner decision 2026-12-16). Every merchant gets a locked Owner role and the
-- default roles; existing OWNER users move to Owner and MEMBER users to a "Member" role with the
-- access they had before. The platform billing merchant (no users) gets none. Permissions JSON is generated from packages/schemas/src/merchant-rbac.ts.

CREATE TABLE "MerchantRole" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isOwner" BOOLEAN NOT NULL DEFAULT false,
    "permissions" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MerchantRole_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MerchantRole_merchantId_name_key" ON "MerchantRole"("merchantId", "name");
-- One Owner role per merchant.
CREATE UNIQUE INDEX "MerchantRole_one_owner_key" ON "MerchantRole"("merchantId") WHERE "isOwner";
ALTER TABLE "MerchantRole" ADD CONSTRAINT "MerchantRole_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "MerchantRole" ("id", "merchantId", "name", "description", "isOwner", "permissions", "createdAt", "updatedAt")
SELECT 'mrl_' || "id" || '_owner', "id", 'Owner', 'Full access. Can’t be changed or deleted.', true, '{"dashboard":"edit","live":"edit","analytics":"edit","confirmations":"edit","refunds":"edit","settlements":"edit","mandates":"edit","webhooks":"edit","reports":"edit","sandbox":"edit","apiKeys":"edit","team":"edit","audit":"edit","profile":"edit","settings":"edit"}'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM "Merchant" WHERE NOT "isPlatform";
INSERT INTO "MerchantRole" ("id", "merchantId", "name", "description", "isOwner", "permissions", "createdAt", "updatedAt")
SELECT 'mrl_' || "id" || '_admin', "id", 'Admin', 'Everything except the Owner role itself.', false, '{"dashboard":"edit","live":"edit","analytics":"edit","confirmations":"edit","refunds":"edit","settlements":"edit","mandates":"edit","webhooks":"edit","reports":"edit","sandbox":"edit","apiKeys":"edit","team":"edit","audit":"edit","profile":"edit","settings":"edit"}'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM "Merchant" WHERE NOT "isPlatform";
INSERT INTO "MerchantRole" ("id", "merchantId", "name", "description", "isOwner", "permissions", "createdAt", "updatedAt")
SELECT 'mrl_' || "id" || '_developer', "id", 'Developer', 'API keys, webhooks and the sandbox; sees payments.', false, '{"dashboard":"view","live":"view","analytics":"view","confirmations":"view","refunds":"view","settlements":"view","mandates":"view","webhooks":"edit","reports":"view","sandbox":"edit","apiKeys":"edit","team":"none","audit":"view","profile":"view","settings":"none"}'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM "Merchant" WHERE NOT "isPlatform";
INSERT INTO "MerchantRole" ("id", "merchantId", "name", "description", "isOwner", "permissions", "createdAt", "updatedAt")
SELECT 'mrl_' || "id" || '_finance', "id", 'Finance', 'Refunds, settlements and reports.', false, '{"dashboard":"view","live":"view","analytics":"view","confirmations":"view","refunds":"edit","settlements":"view","mandates":"view","webhooks":"view","reports":"edit","sandbox":"none","apiKeys":"none","team":"none","audit":"view","profile":"view","settings":"none"}'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM "Merchant" WHERE NOT "isPlatform";
INSERT INTO "MerchantRole" ("id", "merchantId", "name", "description", "isOwner", "permissions", "createdAt", "updatedAt")
SELECT 'mrl_' || "id" || '_viewer', "id", 'Viewer', 'Read-only access to payments and reports.', false, '{"dashboard":"view","live":"view","analytics":"view","confirmations":"view","refunds":"view","settlements":"view","mandates":"view","webhooks":"view","reports":"view","sandbox":"none","apiKeys":"none","team":"none","audit":"none","profile":"view","settings":"none"}'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM "Merchant" WHERE NOT "isPlatform";
INSERT INTO "MerchantRole" ("id", "merchantId", "name", "description", "isOwner", "permissions", "createdAt", "updatedAt")
SELECT 'mrl_' || "id" || '_member', "id", 'Member', 'Previous default role for invited teammates.', false, '{"dashboard":"view","live":"view","analytics":"view","confirmations":"view","refunds":"edit","settlements":"view","mandates":"edit","webhooks":"view","reports":"view","sandbox":"view","apiKeys":"view","team":"none","audit":"view","profile":"view","settings":"none"}'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM "Merchant" WHERE NOT "isPlatform";

ALTER TABLE "MerchantUser" ADD COLUMN "roleId" TEXT;
UPDATE "MerchantUser" SET "roleId" = 'mrl_' || "merchantId" || CASE WHEN "role" = 'OWNER' THEN '_owner' ELSE '_member' END;
-- The Member role is only kept for merchants that had members.
DELETE FROM "MerchantRole" r WHERE r."id" LIKE 'mrl\_%\_member' AND NOT EXISTS (SELECT 1 FROM "MerchantUser" u WHERE u."roleId" = r."id");
ALTER TABLE "MerchantUser" ALTER COLUMN "roleId" SET NOT NULL;
ALTER TABLE "MerchantUser" DROP COLUMN "role";
DROP TYPE "MerchantUserRole";

CREATE INDEX "MerchantUser_roleId_idx" ON "MerchantUser"("roleId");
ALTER TABLE "MerchantUser" ADD CONSTRAINT "MerchantUser_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "MerchantRole"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
