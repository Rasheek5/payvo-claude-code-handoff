import { Injectable, Logger } from '@nestjs/common';
import { WEBHOOK_RETRY_SCHEDULE_SECONDS } from '@payvo/schemas';
import { Clock } from '../common/clock.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SecretBox } from '../secrets/secret-box.service.js';
import { SIGNATURE_HEADER, signPayload } from './signature.js';
import { WebhookHttp } from './webhook-http.js';
import { endpointSecretContext } from './webhook-endpoints.service.js';

/** A claimed delivery is invisible to other workers for this long (covers the 10 s send timeout). */
const LEASE_MS = 60_000;
const SEND_TIMEOUT_MS = 10_000;
const MAX_ERROR_LENGTH = 200;
export const DISPATCH_BATCH = 20;

type Outcome = { ok: true; statusCode: number } | { ok: false; statusCode: number | null; error: string };

/**
 * Sends due webhook deliveries. Safe to run in several processes: each batch is claimed with
 * FOR UPDATE SKIP LOCKED and leased, so a delivery is sent by one worker at a time. Delivery is
 * at-least-once; merchants dedupe on the event id.
 */
@Injectable()
export class WebhookDispatcher {
  private readonly logger = new Logger(WebhookDispatcher.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly http: WebhookHttp,
    private readonly box: SecretBox,
    private readonly clock: Clock,
  ) {}

  /** Sends one batch of due deliveries. Returns how many were attempted. */
  async runOnce(limit = DISPATCH_BATCH): Promise<number> {
    const ids = await this.claim(limit);
    await Promise.all(ids.map((id) => this.deliver(id).catch((e: unknown) => this.logger.error(`Delivery ${id} crashed`, e as Error))));
    return ids.length;
  }

  private claim(limit: number): Promise<string[]> {
    const now = this.clock.now();
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "WebhookDelivery"
        WHERE status = 'pending' AND "nextAttemptAt" <= ${now.toISOString()}::timestamp(3)
        ORDER BY "nextAttemptAt"
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED`;
      const ids = rows.map((r) => r.id);
      if (ids.length) {
        await tx.webhookDelivery.updateMany({ where: { id: { in: ids } }, data: { nextAttemptAt: new Date(now.getTime() + LEASE_MS) } });
      }
      return ids;
    });
  }

  private async deliver(id: string): Promise<void> {
    const d = await this.prisma.webhookDelivery.findUnique({ where: { id }, include: { event: true, endpoint: true } });
    if (!d || d.status !== 'pending') return;
    const outcome = d.endpoint.enabled ? await this.send(d.endpoint, d.event.id, JSON.stringify(d.event.payload)) : null;
    const now = this.clock.now();
    const attempts = d.attempts + 1;

    if (outcome === null) {
      await this.prisma.webhookDelivery.update({ where: { id }, data: { status: 'failed', nextAttemptAt: null, lastError: 'Endpoint disabled' } });
      return;
    }
    if (outcome.ok) {
      await this.prisma.webhookDelivery.update({
        where: { id },
        data: { status: 'delivered', attempts, lastAttemptAt: now, lastStatusCode: outcome.statusCode, lastError: null, deliveredAt: now, nextAttemptAt: null },
      });
      return;
    }
    const delay = WEBHOOK_RETRY_SCHEDULE_SECONDS[attempts - 1];
    await this.prisma.webhookDelivery.update({
      where: { id },
      data: {
        status: delay === undefined ? 'failed' : 'pending',
        attempts,
        lastAttemptAt: now,
        lastStatusCode: outcome.statusCode,
        lastError: outcome.error,
        nextAttemptAt: delay === undefined ? null : new Date(now.getTime() + delay * 1000),
      },
    });
  }

  private async send(endpoint: { id: string; url: string; encryptedSecret: string }, eventId: string, body: string): Promise<Outcome> {
    const secret = this.box.open(endpoint.encryptedSecret, endpointSecretContext(endpoint.id));
    try {
      const res = await this.http.request({
        method: 'POST',
        url: endpoint.url,
        headers: {
          'content-type': 'application/json',
          'user-agent': 'Payvo-Webhooks/1.0',
          'payvo-event-id': eventId,
          [SIGNATURE_HEADER]: signPayload(secret, body, this.clock.now()),
        },
        body,
        timeoutMs: SEND_TIMEOUT_MS,
      });
      // The response body is never stored: it is merchant-controlled and may hold anything.
      if (res.status >= 200 && res.status < 300) return { ok: true, statusCode: res.status };
      return { ok: false, statusCode: res.status, error: `Endpoint responded ${res.status}` };
    } catch (e) {
      const timeout = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
      const error = timeout ? 'Timed out' : `Could not connect${e instanceof Error ? `: ${e.message}` : ''}`;
      return { ok: false, statusCode: null, error: error.slice(0, MAX_ERROR_LENGTH) };
    }
  }
}
