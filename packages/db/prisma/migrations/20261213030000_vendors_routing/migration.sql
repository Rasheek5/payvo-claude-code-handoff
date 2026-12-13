-- Phase 3: vendors, credentials (encrypted), fees, health checks, routing rules, method settings.

-- CreateEnum
CREATE TYPE "VendorStatus" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED');

-- CreateTable
CREATE TABLE "Vendor" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "adapter" TEXT NOT NULL,
    "countries" TEXT[],
    "methods" TEXT[],
    "status" "VendorStatus" NOT NULL DEFAULT 'DRAFT',
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vendor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorCredential" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "type" "ApiKeyType" NOT NULL,
    "keyId" TEXT NOT NULL,
    "encryptedSecret" TEXT NOT NULL,
    "secretLast4" CHAR(4) NOT NULL,
    "encryptedWebhookSecret" TEXT,
    "revokedAt" TIMESTAMP(3),
    "revokedById" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VendorCredential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorFee" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "percent" DECIMAL(7,4) NOT NULL,
    "fixedMinor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorFee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorHealthCheck" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "credentialId" TEXT,
    "ok" BOOLEAN NOT NULL,
    "latencyMs" INTEGER,
    "httpStatus" INTEGER,
    "error" TEXT,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VendorHealthCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoutingRule" (
    "id" TEXT NOT NULL,
    "country" CHAR(2) NOT NULL,
    "method" TEXT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "primaryVendorId" TEXT NOT NULL,
    "fallbackVendorId" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoutingRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MethodSetting" (
    "country" CHAR(2) NOT NULL,
    "method" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "updatedById" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MethodSetting_pkey" PRIMARY KEY ("country","method")
);

-- CreateIndex
CREATE UNIQUE INDEX "Vendor_slug_key" ON "Vendor"("slug");

-- CreateIndex
CREATE INDEX "VendorCredential_vendorId_createdAt_idx" ON "VendorCredential"("vendorId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "VendorFee_vendorId_method_key" ON "VendorFee"("vendorId", "method");

-- CreateIndex
CREATE INDEX "VendorHealthCheck_vendorId_checkedAt_idx" ON "VendorHealthCheck"("vendorId", "checkedAt");

-- CreateIndex
CREATE UNIQUE INDEX "RoutingRule_country_method_currency_key" ON "RoutingRule"("country", "method", "currency");

-- AddForeignKey
ALTER TABLE "VendorCredential" ADD CONSTRAINT "VendorCredential_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorFee" ADD CONSTRAINT "VendorFee_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorHealthCheck" ADD CONSTRAINT "VendorHealthCheck_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorHealthCheck" ADD CONSTRAINT "VendorHealthCheck_credentialId_fkey" FOREIGN KEY ("credentialId") REFERENCES "VendorCredential"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoutingRule" ADD CONSTRAINT "RoutingRule_primaryVendorId_fkey" FOREIGN KEY ("primaryVendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoutingRule" ADD CONSTRAINT "RoutingRule_fallbackVendorId_fkey" FOREIGN KEY ("fallbackVendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

