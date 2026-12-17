-- Security S5: least-privilege merchant API keys. Existing keys keep full access.
ALTER TABLE "MerchantApiKey"
  ADD COLUMN "scopes" TEXT[] NOT NULL DEFAULT ARRAY[
    'payments:read', 'payments:write', 'refunds:read', 'refunds:write',
    'checkout:read', 'checkout:write', 'mandates:read', 'mandates:write'
  ]::TEXT[],
  ADD COLUMN "allowedIps" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- New keys always state their scopes.
ALTER TABLE "MerchantApiKey" ALTER COLUMN "scopes" DROP DEFAULT;
