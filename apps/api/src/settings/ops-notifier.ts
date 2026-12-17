import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { formatAmount, type Currency } from '@payvo/schemas';
import { Clock } from '../common/clock.js';
import { Poller } from '../common/poller.js';
import { ENV, type Env } from '../config/env.js';
import { EmailService } from '../email/email.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PlatformSettings } from './platform-settings.service.js';

const POLL_MS = 60_000;
const BATCH = 200;
/** How far the high-value scan has read: the last succeeded payment it looked at. */
const CURSOR_KEY = 'notifications.high_value_cursor';
type Cursor = { at: string; id: string };

/**
 * Admin → Settings → Notifications. High-value payments are found by a scan of succeeded live
 * payments (never sent from inside a payment's transaction, so a rollback can't send a false
 * alert). The cursor moves even while the alert is off, so switching it on never replays history.
 * Vendor health: called after each check; emails when a credential goes from passing to failing
 * or back.
 */
@Injectable()
export class OpsNotifier implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger(OpsNotifier.name);
  private readonly poller = new Poller(OpsNotifier.name, POLL_MS, () => this.scanHighValue());

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: PlatformSettings,
    private readonly email: EmailService,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onApplicationBootstrap() {
    if (this.env.BACKGROUND_JOBS) this.poller.start();
  }

  onApplicationShutdown() {
    return this.poller.stop();
  }

  /** One page of newly succeeded live payments. Returns true when there may be more. */
  async scanHighValue(): Promise<boolean> {
    const row = await this.prisma.platformSetting.findUnique({ where: { key: CURSOR_KEY } });
    if (!row) {
      await this.saveCursor({ at: this.clock.now().toISOString(), id: '' });
      return false;
    }
    const cursor = row.value as Cursor;
    const at = new Date(cursor.at);
    const page = await this.prisma.payment.findMany({
      where: { mode: 'live', status: 'succeeded', OR: [{ succeededAt: { gt: at } }, { succeededAt: at, id: { gt: cursor.id } }] },
      orderBy: [{ succeededAt: 'asc' }, { id: 'asc' }],
      take: BATCH,
      select: { id: true, amount: true, currency: true, succeededAt: true, merchantId: true, merchant: { select: { legalName: true } } },
    });
    if (!page.length) return false;

    const { recipients, highValue } = await this.settings.notifications();
    if (highValue.enabled && recipients.length) {
      for (const p of page) {
        const threshold = highValue.thresholds[p.currency as Currency];
        if (threshold === undefined || Number(p.amount) < threshold) continue;
        const amount = formatAmount(Number(p.amount), p.currency as Currency);
        await this.send(recipients, `High-value payment: ${amount}`, [
          `${p.merchant.legalName} received ${amount} (live), at or above your ${formatAmount(threshold, p.currency as Currency)} alert.`,
          `Payment: ${p.id}`,
        ], `/merchants/${encodeURIComponent(p.merchantId)}?tab=payments&mode=live`);
      }
    }
    const last = page.at(-1)!;
    await this.saveCursor({ at: last.succeededAt!.toISOString(), id: last.id });
    return page.length === BATCH;
  }

  /** After a health check: email when this credential's result differs from its previous one. */
  async vendorChecked(credentialId: string): Promise<void> {
    const [latest, previous] = await this.prisma.vendorHealthCheck.findMany({
      where: { credentialId },
      orderBy: { checkedAt: 'desc' },
      take: 2,
      include: { vendor: { select: { id: true, name: true } }, credential: { select: { label: true, type: true } } },
    });
    if (!latest || !previous || latest.ok === previous.ok) return;
    const { recipients, vendorDowntime } = await this.settings.notifications();
    if (!vendorDowntime.enabled || !recipients.length) return;
    const key = latest.credential ? `${latest.credential.label} (${latest.credential.type})` : 'a credential';
    const title = latest.ok ? `${latest.vendor.name} is healthy again` : `${latest.vendor.name} is failing health checks`;
    const lines = latest.ok
      ? [`The health check for ${key} passed again${latest.latencyMs ? ` in ${latest.latencyMs} ms` : ''}.`]
      : [`The health check for ${key} failed${latest.httpStatus ? ` (HTTP ${latest.httpStatus})` : ''}.`, ...(latest.error ? [`Error: ${latest.error}`] : []), 'Payments fall back to the next vendor in the Mapper, where one is set.'];
    await this.send(recipients, title, lines, `/vendors/${encodeURIComponent(latest.vendor.id)}`);
  }

  private async send(recipients: string[], title: string, lines: string[], path: string) {
    const link = `${this.env.ADMIN_APP_URL}${path}`;
    await Promise.all(recipients.map((to) => this.email.sendOpsNotification(to, title, lines, link).catch((e) => this.log.warn(`Notification to ${to} failed: ${(e as Error).message}`))));
  }

  private saveCursor(value: Cursor) {
    return this.prisma.platformSetting.upsert({ where: { key: CURSOR_KEY }, create: { key: CURSOR_KEY, value }, update: { value } });
  }
}
