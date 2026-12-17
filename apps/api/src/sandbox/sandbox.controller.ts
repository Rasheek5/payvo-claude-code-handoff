import { Body, Controller, Post } from '@nestjs/common';
import { sandboxCheckoutSchema, sandboxWebhookSchema, type SandboxCheckoutInput, type SandboxWebhookInput } from '@payvo/schemas';
import { PanelMerchant, RequireMerchantPermission } from '../auth/guards.js';
import { ZodPipe } from '../common/zod.pipe.js';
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
