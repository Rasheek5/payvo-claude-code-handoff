import { Module } from '@nestjs/common';
import { CheckoutModule } from '../checkout/checkout.module.js';
import { WebhooksModule } from '../webhooks/webhooks.module.js';
import { SandboxController } from './sandbox.controller.js';
import { SandboxService } from './sandbox.service.js';

/** Merchant Dev Sandbox. */
@Module({ imports: [CheckoutModule, WebhooksModule], controllers: [SandboxController], providers: [SandboxService] })
export class SandboxModule {}
