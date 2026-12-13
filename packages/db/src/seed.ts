/**
 * Bootstraps the first Super Admin. Admins are invite-only, so this creates an INVITED
 * Super Admin and prints a one-time setup link (48 h). Run: pnpm db:seed
 * Requires DATABASE_URL, SEED_SUPER_ADMIN_EMAIL, ADMIN_APP_URL.
 */
import { createHash, randomBytes } from 'node:crypto';
import { createPrismaClient } from './index.js';

async function main() {
  const url = process.env.DATABASE_URL;
  const email = process.env.SEED_SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const appUrl = process.env.ADMIN_APP_URL ?? 'http://localhost:3001';
  if (!url || !email) throw new Error('DATABASE_URL and SEED_SUPER_ADMIN_EMAIL are required');

  const prisma = createPrismaClient(url);
  try {
    if (await prisma.adminUser.count({ where: { role: 'SUPER_ADMIN' } })) {
      console.log('A Super Admin already exists; nothing to do.');
      return;
    }
    const user = await prisma.adminUser.create({ data: { email, role: 'SUPER_ADMIN' } });
    const token = randomBytes(32).toString('base64url');
    await prisma.setupToken.create({
      data: {
        type: 'admin',
        realm: 'admin',
        subjectId: user.id,
        tokenHash: createHash('sha256').update(token).digest('hex'),
        expiresAt: new Date(Date.now() + 48 * 3600 * 1000),
      },
    });
    await prisma.auditLog.create({
      data: { actorType: 'SYSTEM', action: 'admin.seed_super_admin', entityType: 'AdminUser', entityId: user.id },
    });
    console.log(`Super Admin invited: ${email}\nSetup link (valid 48 h, shown once):\n${appUrl}/setup/${token}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
