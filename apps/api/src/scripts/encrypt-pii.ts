/**
 * One-off: encrypts customer PII written before encryption at rest (docs/SECURITY.md, S3).
 *   pnpm --filter @payvo/api build && pnpm --filter @payvo/api pii:encrypt
 */
import { loadEnv } from '../config/env.js';
import { encryptLegacyPii } from '../prisma/pii-backfill.js';
import { PrismaService } from '../prisma/prisma.service.js';

const prisma = new PrismaService(loadEnv());
try {
  console.log(`Encrypted ${await encryptLegacyPii(prisma)} rows.`);
} finally {
  await prisma.$disconnect();
}
