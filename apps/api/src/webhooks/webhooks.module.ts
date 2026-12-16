import { Module } from '@nestjs/common';
import { OutboxService } from './outbox.service.js';
import { WebhookDeliveriesService } from './webhook-deliveries.service.js';
import { WebhookDispatcher } from './webhook-dispatcher.js';
import { WebhookEndpointsService } from './webhook-endpoints.service.js';
import { FetchWebhookHttp, WebhookHttp } from './webhook-http.js';
import { WebhookWorker } from './webhook-worker.js';
import { MerchantWebhooksController, WebhooksController } from './webhooks.controller.js';

@Module({
  controllers: [WebhooksController, MerchantWebhooksController],
  providers: [
    OutboxService,
    WebhookEndpointsService,
    WebhookDeliveriesService,
    WebhookDispatcher,
    WebhookWorker,
    { provide: WebhookHttp, useClass: FetchWebhookHttp },
  ],
  exports: [OutboxService],
})
export class WebhooksModule {}
