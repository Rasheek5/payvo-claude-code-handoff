import { Module } from '@nestjs/common';
import { CheckoutModule } from '../checkout/checkout.module.js';
import { WebhooksModule } from '../webhooks/webhooks.module.js';
import { AdminSandboxController, SandboxController } from './sandbox.controller.js';
import { SandboxService } from './sandbox.service.js';

/** Dev Sandbox: merchant panel, and staff acting for a merchant. */
@Module({ imports: [CheckoutModule, WebhooksModule], controllers: [SandboxController, AdminSandboxController], providers: [SandboxService] })
export class SandboxModule {}
