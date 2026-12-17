import { Injectable } from '@nestjs/common';
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  maintenanceSettingsSchema,
  notificationSettingsSchema,
  type MaintenanceStatus,
  type NotificationSettings,
  type PlatformSettingsView,
} from '@payvo/schemas';
import type { z } from 'zod';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { apiError } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { PrismaService, type Db } from '../prisma/prisma.service.js';
import { SecurityAlerts } from '../security/security-alerts.service.js';

const MAINTENANCE_KEY = 'maintenance';
const NOTIFICATIONS_KEY = 'notifications';
const ENTITY = 'PlatformSetting';
/** Payment entry points read maintenance on every request: a short cache keeps that off the DB. */
const CACHE_MS = 5_000;
const OFF: MaintenanceStatus = { enabled: false, message: null, since: null };

type MaintenanceInput = z.output<typeof maintenanceSettingsSchema>;

/**
 * Admin → Settings: maintenance mode and operational notifications, stored as PlatformSetting
 * rows. Changes are audited; switching maintenance on also raises a security alert.
 */
@Injectable()
export class PlatformSettings {
  private cached: { at: number; value: MaintenanceStatus } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly alerts: SecurityAlerts,
    private readonly clock: Clock,
  ) {}

  async view(): Promise<PlatformSettingsView> {
    const [maintenance, notifications] = await Promise.all([this.read(this.prisma, MAINTENANCE_KEY, OFF), this.notifications()]);
    return { maintenance, notifications };
  }

  async maintenance(): Promise<MaintenanceStatus> {
    const now = Date.now();
    if (this.cached && now - this.cached.at < CACHE_MS) return this.cached.value;
    const value = await this.read(this.prisma, MAINTENANCE_KEY, OFF);
    this.cached = { at: now, value };
    return value;
  }

  /** Call at each payment entry point: refuses new processing while maintenance mode is on. */
  async assertProcessing(): Promise<void> {
    const m = await this.maintenance();
    if (m.enabled) {
      throw apiError(503, 'MAINTENANCE', m.message ?? 'Payment processing is paused for maintenance. Please try again shortly.');
    }
  }

  notifications(): Promise<NotificationSettings> {
    return this.read(this.prisma, NOTIFICATIONS_KEY, DEFAULT_NOTIFICATION_SETTINGS);
  }

  async setMaintenance(actor: Actor, input: MaintenanceInput, meta: RequestMeta): Promise<MaintenanceStatus> {
    const next = await this.prisma.$transaction(async (tx) => {
      const before = await this.read(tx, MAINTENANCE_KEY, OFF);
      const value: MaintenanceStatus = {
        enabled: input.enabled,
        message: input.message,
        // Keep the original start time while it stays on.
        since: input.enabled ? (before.enabled ? before.since : this.clock.now().toISOString()) : null,
      };
      await this.write(tx, MAINTENANCE_KEY, value, actor);
      const action = input.enabled === before.enabled ? 'settings.maintenance_updated' : input.enabled ? 'settings.maintenance_on' : 'settings.maintenance_off';
      await this.audit.record({ actor, action, entityType: ENTITY, entityId: MAINTENANCE_KEY, before: { ...before }, after: { ...value }, meta }, tx);
      return { value, turnedOn: input.enabled && !before.enabled };
    });
    this.cached = null;
    if (next.turnedOn) await this.alerts.raise('maintenance_enabled', { subject: next.value.since!, entityType: ENTITY, entityId: MAINTENANCE_KEY, facts: { message: next.value.message } });
    return next.value;
  }

  async setNotifications(actor: Actor, input: NotificationSettings, meta: RequestMeta): Promise<NotificationSettings> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.read(tx, NOTIFICATIONS_KEY, DEFAULT_NOTIFICATION_SETTINGS);
      await this.write(tx, NOTIFICATIONS_KEY, input, actor);
      await this.audit.record({ actor, action: 'settings.notifications_updated', entityType: ENTITY, entityId: NOTIFICATIONS_KEY, before, after: input, meta }, tx);
    });
    return input;
  }

  private async read<T>(db: Db, key: string, fallback: T): Promise<T> {
    const row = await db.platformSetting.findUnique({ where: { key } });
    if (!row) return fallback;
    if (key === NOTIFICATIONS_KEY) {
      // Stored settings from an older shape fall back to the defaults rather than breaking.
      const parsed = notificationSettingsSchema.safeParse(row.value);
      return (parsed.success ? parsed.data : fallback) as T;
    }
    return row.value as T;
  }

  private write(db: Db, key: string, value: object, actor: Actor) {
    return db.platformSetting.upsert({
      where: { key },
      create: { key, value, updatedById: actor.id ?? null },
      update: { value, updatedById: actor.id ?? null },
    });
  }
}
