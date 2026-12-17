-- Business Profile change requests, reviewed by Payvo before they apply.
CREATE TYPE "ProfileChangeStatus" AS ENUM ('pending', 'approved', 'rejected', 'withdrawn');

CREATE TABLE "ProfileChange" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "dataSealed" TEXT NOT NULL,
    "status" "ProfileChangeStatus" NOT NULL DEFAULT 'pending',
    "submittedById" TEXT NOT NULL,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProfileChange_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ProfileChange_status_createdAt_idx" ON "ProfileChange"("status", "createdAt");
CREATE INDEX "ProfileChange_merchantId_createdAt_idx" ON "ProfileChange"("merchantId", "createdAt");
-- At most one request waiting per merchant and section.
CREATE UNIQUE INDEX "ProfileChange_one_pending" ON "ProfileChange"("merchantId", "section") WHERE "status" = 'pending';

ALTER TABLE "ProfileChange" ADD CONSTRAINT "ProfileChange_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
