import { autoApproveSettingsSchema, type AutoApproveSettings } from '@payvo/schemas';
import type { Db } from '../prisma/prisma.service.js';

export const AUTO_APPROVE_KEY = 'risk.autoApprove';
const OFF: AutoApproveSettings = { enabled: false, limits: {} };

/** The stored auto-approve settings; off when never set or no longer valid. */
export async function readAutoApprove(db: Db): Promise<AutoApproveSettings> {
  const row = await db.platformSetting.findUnique({ where: { key: AUTO_APPROVE_KEY } });
  return autoApproveSettingsSchema.safeParse(row?.value).data ?? OFF;
}

/** Strictly below the currency's limit, and only while auto-approve is on. */
export function isBelowLimit(s: AutoApproveSettings, currency: string, amount: bigint): boolean {
  const limit = s.enabled ? s.limits[currency as keyof AutoApproveSettings['limits']] : undefined;
  return limit !== undefined && amount < BigInt(limit);
}
