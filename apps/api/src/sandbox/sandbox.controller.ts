import { Body, Controller, Inject, Param, Post } from '@nestjs/common';
import { sandboxCheckoutSchema, sandboxWebhookSchema, type SandboxCheckoutInput, type SandboxWebhookInput } from '@payvo/schemas';
import { AuditService } from '../audit/audit.service.js';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, PanelMerchant, RequireMerchantPermission, RequirePermission, type AuthContext } from '../auth/guards.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { ENV, type Env } from '../config/env.js';
import { SandboxService } from './sandbox.service.js';

/** Merchant panel → Dev Sandbox. Test mode only. */
@Controller('merchant/sandbox')
export class SandboxController {
  constructor(private readonly sandbox: SandboxService) {}

  @RequireMerchantPermission('sandbox', 'edit')
  @Post('checkout-sessions')
  checkout(@PanelMerchant() merchantId: string, @Body(new ZodPipe(sandboxCheckoutSchema)) body: SandboxCheckoutInput) {
    return this.sandbox.createCheckout(merchantId, body);
  }

  @RequireMerchantPermission('sandbox', 'edit')
  @Post('webhooks')
  webhook(@PanelMerchant() merchantId: string, @Body(new ZodPipe(sandboxWebhookSchema)) body: SandboxWebhookInput) {
    return this.sandbox.sendWebhook(merchantId, body);
  }
}

/**
 * Admin → Dev Sandbox: staff run the same tools for a merchant, e.g. to reproduce an integration
 * problem. Test mode only; audited, so the merchant sees in its log that staff created test data.
 */
@Controller('admin/sandbox/merchants/:merchantId')
export class AdminSandboxController {
  constructor(
    private readonly sandbox: SandboxService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @RequirePermission('sandbox', 'edit')
  @Post('checkout-sessions')
  async checkout(
    @CurrentAuth() auth: AuthContext,
    @Param('merchantId') merchantId: string,
    @Body(new ZodPipe(sandboxCheckoutSchema)) body: SandboxCheckoutInput,
    @Meta() meta: RequestMeta,
  ) {
    const back = `${this.env.ADMIN_APP_URL}/sandbox?${new URLSearchParams({ merchant: merchantId })}`;
    const result = await this.sandbox.createCheckout(merchantId, body, back);
    await this.audit.record({ actor: actorFor(auth.user), merchantId, action: 'sandbox.test_checkout_created', entityType: 'CheckoutSession', entityId: result.session.id, after: { mode: 'test', amount: body.amount, currency: body.currency }, meta });
    return result;
  }

  @RequirePermission('sandbox', 'edit')
  @Post('webhooks')
  async webhook(
    @CurrentAuth() auth: AuthContext,
    @Param('merchantId') merchantId: string,
    @Body(new ZodPipe(sandboxWebhookSchema)) body: SandboxWebhookInput,
    @Meta() meta: RequestMeta,
  ) {
    const result = await this.sandbox.sendWebhook(merchantId, body);
    await this.audit.record({ actor: actorFor(auth.user), merchantId, action: 'sandbox.test_webhook_sent', entityType: 'WebhookEndpoint', entityId: body.endpointId, after: { mode: 'test', type: body.type, eventId: result.eventId }, meta });
    return result;
  }
}
