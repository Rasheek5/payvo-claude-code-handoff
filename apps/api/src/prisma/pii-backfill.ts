import type { PrismaService } from './prisma.service.js';

const BATCH = 500;

/**
 * Encrypts customer PII written before encryption at rest (docs/SECURITY.md, S3). Re-runnable:
 * sealed rows are skipped. Each row is rewritten through PrismaService, whose extension seals
 * the value and sets its blind index. AuditLog rows are immutable by design, so older audit IPs
 * stay as written. Returns how many rows it sealed.
 */
export async function encryptLegacyPii(prisma: PrismaService): Promise<number> {
  const legacyIds = async (table: 'Payment' | 'CheckoutSession' | 'Mandate', column: 'customerEmail' | 'customerName') =>
    (
      await prisma.$queryRawUnsafe<{ id: string }[]>(
        `SELECT "id" FROM "${table}" WHERE "${column}" IS NOT NULL AND "${column}" !~ '^k[0-9]+\\.' LIMIT ${BATCH}`,
      )
    ).map((r) => r.id);

  let total = 0;
  for (let ids = await legacyIds('Payment', 'customerEmail'); ids.length; ids = await legacyIds('Payment', 'customerEmail')) {
    for (const id of ids) {
      const { customerEmail } = await prisma.payment.findUniqueOrThrow({ where: { id }, select: { customerEmail: true } });
      await prisma.payment.update({ where: { id }, data: { customerEmail } });
    }
    total += ids.length;
  }
  for (let ids = await legacyIds('CheckoutSession', 'customerEmail'); ids.length; ids = await legacyIds('CheckoutSession', 'customerEmail')) {
    for (const id of ids) {
      const { customerEmail } = await prisma.checkoutSession.findUniqueOrThrow({ where: { id }, select: { customerEmail: true } });
      await prisma.checkoutSession.update({ where: { id }, data: { customerEmail } });
    }
    total += ids.length;
  }
  for (const column of ['customerEmail', 'customerName'] as const) {
    for (let ids = await legacyIds('Mandate', column); ids.length; ids = await legacyIds('Mandate', column)) {
      for (const id of ids) {
        const m = await prisma.mandate.findUniqueOrThrow({ where: { id }, select: { customerEmail: true, customerName: true } });
        await prisma.mandate.update({ where: { id }, data: { customerEmail: m.customerEmail, customerName: m.customerName } });
      }
      total += ids.length;
    }
  }
  return total;
}
