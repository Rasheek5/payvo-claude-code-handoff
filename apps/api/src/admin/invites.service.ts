import { Injectable } from '@nestjs/common';
import { SETUP_TOKEN_TTL_SECONDS, type AdminInviteBody, type MerchantInviteBody } from '@payvo/schemas';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { apiError } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { EmailService } from '../email/email.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Admin staff and merchants are invite-only. The email carries a one-time setup link. */
@Injectable()
export class InvitesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly email: EmailService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  async inviteAdmin(actor: Actor, body: AdminInviteBody, meta: RequestMeta) {
    if (await this.prisma.adminUser.findUnique({ where: { email: body.email } })) {
      throw apiError(409, 'EMAIL_TAKEN', 'An admin with this email already exists');
    }
    const token = this.crypto.randomToken();
    const user = await this.prisma.$transaction(async (tx) => {
      const u = await tx.adminUser.create({
        data: { email: body.email, role: body.role, fullName: body.fullName, invitedById: actor.id ?? null },
      });
      await tx.setupToken.create({
        data: {
          type: 'admin',
          realm: 'admin',
          subjectId: u.id,
          tokenHash: this.crypto.sha256(token),
          expiresAt: new Date(this.clock.now().getTime() + SETUP_TOKEN_TTL_SECONDS.admin * 1000),
          createdById: actor.id ?? null,
        },
      });
      await this.audit.record(
        { actor, action: 'admin.invite', entityType: 'AdminUser', entityId: u.id, after: { email: u.email, role: u.role }, meta },
        tx,
      );
      return u;
    });
    await this.email.sendAdminInvite(user.email, token);
    return { id: user.id, email: user.email, role: user.role, status: user.status };
  }

  async inviteMerchant(actor: Actor, body: MerchantInviteBody, meta: RequestMeta) {
    if (await this.prisma.merchantUser.findUnique({ where: { email: body.email } })) {
      throw apiError(409, 'EMAIL_TAKEN', 'A merchant user with this email already exists');
    }
    const token = this.crypto.randomToken();
    const { merchant, user } = await this.prisma.$transaction(async (tx) => {
      const merchant = await tx.merchant.create({ data: { legalName: body.legalName, country: body.country } });
      const user = await tx.merchantUser.create({ data: { merchantId: merchant.id, email: body.email, role: 'OWNER' } });
      await tx.setupToken.create({
        data: {
          type: 'merchant',
          realm: 'merchant',
          subjectId: user.id,
          tokenHash: this.crypto.sha256(token),
          expiresAt: new Date(this.clock.now().getTime() + SETUP_TOKEN_TTL_SECONDS.merchant * 1000),
          createdById: actor.id ?? null,
        },
      });
      await this.audit.record(
        {
          actor,
          action: 'merchant.invite',
          entityType: 'Merchant',
          entityId: merchant.id,
          after: { legalName: merchant.legalName, country: merchant.country, ownerEmail: user.email },
          meta,
        },
        tx,
      );
      return { merchant, user };
    });
    await this.email.sendMerchantInvite(user.email, token, merchant.legalName);
    return { merchantId: merchant.id, userId: user.id, status: merchant.status };
  }
}
