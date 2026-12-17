import { z } from 'zod';
import { emailSchema } from './auth.js';
import { CURRENCIES, type Currency } from './money.js';

/**
 * Admin → Settings (payvo-admin-v3 "General" and "Notifications").
 *
 * Maintenance mode pauses payment processing: new payments, checkout payments, mandates and
 * refunds are refused (503 MAINTENANCE). Updates for payments already under way still land, and
 * payouts are not affected.
 */
export const maintenanceSettingsSchema = z.object({
  enabled: z.boolean(),
  /** Shown to merchants' API clients and on the hosted checkout. */
  message: z.string().trim().max(200).nullable().default(null),
});
export type MaintenanceInput = z.input<typeof maintenanceSettingsSchema>;

export interface MaintenanceStatus {
  enabled: boolean;
  message: string | null;
  /** When it was switched on. */
  since: string | null;
}

/** Most addresses notifications go to. */
export const NOTIFY_MAX_RECIPIENTS = 10;

/**
 * Operational notifications, emailed to `recipients`. High-value: a live payment that succeeds
 * at or above its currency's threshold (minor units; no FX, so one per currency, unset = off).
 * Vendor downtime: a vendor's health check starts failing, or recovers.
 */
export const notificationSettingsSchema = z.object({
  recipients: z.array(emailSchema).max(NOTIFY_MAX_RECIPIENTS).transform((r) => [...new Set(r)]),
  highValue: z.object({
    enabled: z.boolean(),
    thresholds: z.partialRecord(z.enum(CURRENCIES as [Currency, ...Currency[]]), z.number().int().positive()),
  }),
  vendorDowntime: z.object({ enabled: z.boolean() }),
});
export type NotificationSettings = z.output<typeof notificationSettingsSchema>;

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  recipients: [],
  highValue: { enabled: false, thresholds: {} },
  vendorDowntime: { enabled: true },
};

export interface PlatformSettingsView {
  maintenance: MaintenanceStatus;
  notifications: NotificationSettings;
}
