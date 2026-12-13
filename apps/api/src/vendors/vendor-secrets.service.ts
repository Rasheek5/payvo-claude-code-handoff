import { Injectable } from '@nestjs/common';
import { CREDENTIAL_TYPES_FOR_MODE, type PaymentMode } from '@payvo/schemas';
import { PrismaService } from '../prisma/prisma.service.js';
import { SecretBox } from '../secrets/secret-box.service.js';
import type { AdapterCredential } from './adapters/vendor-adapter.js';

/** Encryption context binds each ciphertext to its row and field. */
export const credentialSecretContext = (id: string, field: 'secret' | 'webhookSecret') => `VendorCredential:${id}:${field}`;

/**
 * The only reader of decrypted vendor secrets. Plaintext lives in memory just for the vendor call
 * and is never logged, stored or returned by the API.
 */
@Injectable()
export class VendorSecrets {
  constructor(
    private readonly prisma: PrismaService,
    private readonly box: SecretBox,
  ) {}

  /** The newest active credential usable in `mode` (live: live; test: test, then sandbox). */
  async credentialFor(vendorId: string, mode: PaymentMode): Promise<{ id: string; credential: AdapterCredential } | null> {
    const types = CREDENTIAL_TYPES_FOR_MODE[mode];
    const creds = await this.prisma.vendorCredential.findMany({
      where: { vendorId, revokedAt: null, type: { in: [...types] } },
      orderBy: { createdAt: 'desc' },
    });
    const cred = creds.sort((a, b) => types.indexOf(a.type) - types.indexOf(b.type))[0];
    return cred ? { id: cred.id, credential: this.open(cred) } : null;
  }

  /** A specific credential (the one that accepted a payment), even if revoked since: in-flight payments still need it. */
  async credentialById(id: string): Promise<AdapterCredential | null> {
    const cred = await this.prisma.vendorCredential.findUnique({ where: { id } });
    return cred ? this.open(cred) : null;
  }

  open(cred: { id: string; type: AdapterCredential['type']; keyId: string; encryptedSecret: string }): AdapterCredential {
    return { type: cred.type, keyId: cred.keyId, secret: this.box.open(cred.encryptedSecret, credentialSecretContext(cred.id, 'secret')) };
  }

  /** Webhook signing secrets of the vendor's active credentials. Revoked ones no longer authenticate events. */
  async webhookSecrets(vendorId: string): Promise<string[]> {
    const creds = await this.prisma.vendorCredential.findMany({
      where: { vendorId, revokedAt: null, encryptedWebhookSecret: { not: null } },
      select: { id: true, encryptedWebhookSecret: true },
    });
    return creds.map((c) => this.box.open(c.encryptedWebhookSecret!, credentialSecretContext(c.id, 'webhookSecret')));
  }
}
