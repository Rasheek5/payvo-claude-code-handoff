import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { HealthCheckView, VendorAdapterId, VendorDetail } from '@payvo/schemas';
import type { vendorCredentialCreateSchema } from '@payvo/schemas';
import type { z } from 'zod';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { apiError, notFound } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SecretBox } from '../secrets/secret-box.service.js';
import { AdapterRegistry } from './adapters/adapter-registry.js';
import { toCheckView } from './vendor-views.js';
import { VendorsService } from './vendors.service.js';

type CreateInput = z.output<typeof vendorCredentialCreateSchema>;
const ENTITY = 'VendorCredential';

/** Encryption context binds each ciphertext to its row and field. */
const secretContext = (id: string, field: 'secret' | 'webhookSecret') => `${ENTITY}:${id}:${field}`;

/**
 * Vendor API credentials. Secrets are encrypted with SecretBox before they reach the database and
 * are never returned by the API ("shown once" = only at entry, by the person typing them).
 */
@Injectable()
export class VendorCredentialsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vendors: VendorsService,
    private readonly adapters: AdapterRegistry,
    private readonly box: SecretBox,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  async add(actor: Actor, vendorId: string, body: CreateInput, meta: RequestMeta): Promise<VendorDetail> {
    await this.prisma.$transaction(async (tx) => {
      const vendor = await this.vendors.findOrThrow(tx, vendorId);
      const formatError = this.adapters.get(vendor.adapter as VendorAdapterId).validateFormat(body);
      if (formatError) throw apiError(422, 'CREDENTIAL_FORMAT', formatError);

      const id = randomUUID();
      await tx.vendorCredential.create({
        data: {
          id,
          vendorId,
          label: body.label,
          type: body.type,
          keyId: body.keyId,
          encryptedSecret: this.box.seal(body.secret, secretContext(id, 'secret')),
          secretLast4: body.secret.slice(-4),
          encryptedWebhookSecret: body.webhookSecret ? this.box.seal(body.webhookSecret, secretContext(id, 'webhookSecret')) : null,
          createdById: actor.id!,
        },
      });
      await this.audit.record(
        { actor, action: 'vendor.credential_added', entityType: ENTITY, entityId: id, after: { vendorId, label: body.label, type: body.type, keyId: body.keyId }, meta },
        tx,
      );
    });
    return this.vendors.get(vendorId);
  }

  /** An ACTIVE vendor must keep at least one active credential (pause it first to revoke the last one). */
  async revoke(actor: Actor, vendorId: string, credentialId: string, meta: RequestMeta): Promise<VendorDetail> {
    await this.prisma.$transaction(async (tx) => {
      const vendor = await this.vendors.findOrThrow(tx, vendorId);
      const cred = await tx.vendorCredential.findFirst({ where: { id: credentialId, vendorId } });
      if (!cred) throw notFound('Credential');
      if (cred.revokedAt) throw apiError(409, 'INVALID_STATE', 'This credential is already revoked');
      const othersActive = vendor.credentials.filter((c) => !c.revokedAt).length - 1;
      if (vendor.status === 'ACTIVE' && othersActive === 0) {
        throw apiError(409, 'INVALID_STATE', 'This is the active vendor’s last credential. Add another or pause the vendor first.');
      }
      await tx.vendorCredential.update({ where: { id: credentialId }, data: { revokedAt: this.clock.now(), revokedById: actor.id } });
      await this.audit.record({ actor, action: 'vendor.credential_revoked', entityType: ENTITY, entityId: credentialId, after: { vendorId, label: cred.label }, meta }, tx);
    });
    return this.vendors.get(vendorId);
  }

  /** "Test connection": decrypts the secret in memory, calls the vendor, and records the outcome. */
  async check(vendorId: string, credentialId: string): Promise<HealthCheckView> {
    const vendor = await this.vendors.findOrThrow(this.prisma, vendorId);
    const cred = await this.prisma.vendorCredential.findFirst({ where: { id: credentialId, vendorId } });
    if (!cred) throw notFound('Credential');
    if (cred.revokedAt) throw apiError(409, 'INVALID_STATE', 'This credential is revoked');

    const result = await this.adapters.get(vendor.adapter as VendorAdapterId).checkCredentials({
      type: cred.type,
      keyId: cred.keyId,
      secret: this.box.open(cred.encryptedSecret, secretContext(cred.id, 'secret')),
    });
    const row = await this.prisma.vendorHealthCheck.create({
      data: { vendorId, credentialId, ok: result.ok, latencyMs: result.latencyMs, httpStatus: result.httpStatus, error: result.error, checkedAt: this.clock.now() },
    });
    return toCheckView(row);
  }
}
