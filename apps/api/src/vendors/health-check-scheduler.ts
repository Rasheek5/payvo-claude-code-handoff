import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { Clock } from '../common/clock.js';
import { Poller } from '../common/poller.js';
import { ENV, type Env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { OpsNotifier } from '../settings/ops-notifier.js';
import { VendorCredentialsService } from './vendor-credentials.service.js';

/** How often the scheduler looks for credentials that are due. */
const POLL_MS = 60_000;

/**
 * Tests every active credential of every ACTIVE vendor once per VENDOR_HEALTH_INTERVAL_MINUTES,
 * feeding the uptime and latency on the Vendors screen. "Due" is read from the latest stored
 * check, so restarts don't cause bursts and several API processes rarely test the same key twice.
 */
@Injectable()
export class HealthCheckScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(HealthCheckScheduler.name);
  private readonly poller = new Poller(HealthCheckScheduler.name, POLL_MS, async () => {
    await this.runOnce();
    return false;
  });

  constructor(
    private readonly prisma: PrismaService,
    private readonly credentials: VendorCredentialsService,
    private readonly notifier: OpsNotifier,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onApplicationBootstrap() {
    if (this.env.BACKGROUND_JOBS) this.poller.start();
  }

  onApplicationShutdown() {
    return this.poller.stop();
  }

  /** Checks every due credential. Returns how many were checked. */
  async runOnce(): Promise<number> {
    const dueBefore = new Date(this.clock.now().getTime() - this.env.VENDOR_HEALTH_INTERVAL_MINUTES * 60_000);
    const due = await this.prisma.vendorCredential.findMany({
      where: {
        revokedAt: null,
        vendor: { status: 'ACTIVE' },
        NOT: { checks: { some: { checkedAt: { gt: dueBefore } } } },
      },
      select: { id: true, vendorId: true },
    });
    for (const c of due) {
      try {
        await this.credentials.check(c.vendorId, c.id);
        await this.notifier.vendorChecked(c.id);
      } catch (e) {
        // A credential revoked mid-run, for instance. The others still get checked.
        this.logger.warn(`Health check skipped for credential ${c.id}: ${(e as Error).message}`);
      }
    }
    return due.length;
  }
}
