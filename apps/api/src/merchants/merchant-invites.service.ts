import { Injectable } from '@nestjs/common';
import type { MerchantInviteBody } from '@payvo/schemas';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { SetupTokenService } from '../auth/setup-token.service.js';
import { apiError } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { EmailService } from '../email/email.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { defaultAccountData } from './merchant-accounts.service.js';
import { defaultRolesData } from './merchant-roles.js';

/** Merchants are invite-only: creates the Merchant (INVITED) with its default roles and its owner, and emails a 72 h setup link. */
@Injectable()
export class MerchantInvitesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly setupTokens: SetupTokenService,
    private readonly email: EmailService,
    private readonly audit: AuditService,
  ) {}

  async invite(actor: Actor, body: MerchantInviteBody, meta: RequestMeta) {
    if (await this.prisma.merchantUser.findUnique({ where: { email: body.email } })) {
      throw apiError(409, 'EMAIL_TAKEN', 'A merchant user with this email already exists');
    }
    const { merchant, user, token } = await this.prisma.$transaction(async (tx) => {
      const { ownerRoleId, roles } = defaultRolesData();
      const merchant = await tx.merchant.create({ data: { legalName: body.legalName, country: body.country, accounts: defaultAccountData(), roles } });
      const user = await tx.merchantUser.create({ data: { merchantId: merchant.id, email: body.email, roleId: ownerRoleId } });
      const { token } = await this.setupTokens.issue(tx, { type: 'merchant', realm: 'merchant', subjectId: user.id, createdById: actor.id });
      await this.audit.record(
        {
          actor,
          merchantId: merchant.id,
          action: 'merchant.invite',
          entityType: 'Merchant',
          entityId: merchant.id,
          after: { legalName: merchant.legalName, country: merchant.country, ownerEmail: user.email },
          meta,
        },
        tx,
      );
      return { merchant, user, token };
    });
    await this.email.sendMerchantInvite(user.email, token, merchant.legalName);
    return { merchantId: merchant.id, userId: user.id, status: merchant.status };
  }
}
