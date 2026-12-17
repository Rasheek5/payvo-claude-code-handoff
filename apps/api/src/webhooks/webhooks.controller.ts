import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { deliveryQuerySchema, webhookEndpointCreateSchema, webhookEndpointUpdateSchema, type DeliveryQuery } from '@payvo/schemas';
import type { z } from 'zod';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, PanelMerchant, RequireMerchantPermission, RequirePermission, type AuthContext, RequireStepUp } from '../auth/guards.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { WebhookDeliveriesService } from './webhook-deliveries.service.js';
import { WebhookEndpointsService } from './webhook-endpoints.service.js';

@Controller('admin')
export class WebhooksController {
  constructor(
    private readonly endpoints: WebhookEndpointsService,
    private readonly deliveries: WebhookDeliveriesService,
  ) {}

  @RequirePermission('webhooks', 'view')
  @Get('merchants/:merchantId/webhook-endpoints')
  list(@Param('merchantId') merchantId: string) {
    return this.endpoints.list(merchantId);
  }

  @RequirePermission('webhooks', 'edit')
  @RequireStepUp()
  @Post('merchants/:merchantId/webhook-endpoints')
  create(
    @CurrentAuth() auth: AuthContext,
    @Param('merchantId') merchantId: string,
    @Body(new ZodPipe(webhookEndpointCreateSchema)) body: z.output<typeof webhookEndpointCreateSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.endpoints.create(actorFor(auth.user), merchantId, body, meta);
  }

  @RequirePermission('webhooks', 'edit')
  @RequireStepUp()
  @Patch('merchants/:merchantId/webhook-endpoints/:id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('merchantId') merchantId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(webhookEndpointUpdateSchema)) body: z.output<typeof webhookEndpointUpdateSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.endpoints.setEnabled(actorFor(auth.user), merchantId, id, body.enabled, meta);
  }

  @RequirePermission('webhooks', 'edit')
  @Delete('merchants/:merchantId/webhook-endpoints/:id')
  @HttpCode(204)
  async remove(@CurrentAuth() auth: AuthContext, @Param('merchantId') merchantId: string, @Param('id') id: string, @Meta() meta: RequestMeta) {
    await this.endpoints.remove(actorFor(auth.user), merchantId, id, meta);
  }

  @RequirePermission('webhooks', 'view')
  @Get('webhooks/deliveries')
  deliveriesList(@Query(new ZodPipe(deliveryQuerySchema)) q: DeliveryQuery) {
    return this.deliveries.list(q);
  }

  @RequirePermission('webhooks', 'edit')
  @Post('webhooks/deliveries/:id/retry')
  retry(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Meta() meta: RequestMeta) {
    return this.deliveries.retry(actorFor(auth.user), id, meta);
  }
}

/** Merchant panel → Webhooks: the signed-in merchant's endpoints and their deliveries. */
@Controller('merchant/webhooks')
export class MerchantWebhooksController {
  constructor(
    private readonly endpoints: WebhookEndpointsService,
    private readonly deliveries: WebhookDeliveriesService,
  ) {}

  @RequireMerchantPermission('webhooks', 'view')
  @Get('endpoints')
  list(@PanelMerchant() merchantId: string) {
    return this.endpoints.list(merchantId);
  }

  @RequireMerchantPermission('webhooks', 'edit')
  @RequireStepUp()
  @Post('endpoints')
  create(
    @CurrentAuth() auth: AuthContext,
    @PanelMerchant() merchantId: string,
    @Body(new ZodPipe(webhookEndpointCreateSchema)) body: z.output<typeof webhookEndpointCreateSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.endpoints.create(actorFor(auth.user), merchantId, body, meta);
  }

  @RequireMerchantPermission('webhooks', 'edit')
  @RequireStepUp()
  @Patch('endpoints/:id')
  update(
    @CurrentAuth() auth: AuthContext,
    @PanelMerchant() merchantId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(webhookEndpointUpdateSchema)) body: z.output<typeof webhookEndpointUpdateSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.endpoints.setEnabled(actorFor(auth.user), merchantId, id, body.enabled, meta);
  }

  @RequireMerchantPermission('webhooks', 'edit')
  @Delete('endpoints/:id')
  @HttpCode(204)
  async remove(@CurrentAuth() auth: AuthContext, @PanelMerchant() merchantId: string, @Param('id') id: string, @Meta() meta: RequestMeta) {
    await this.endpoints.remove(actorFor(auth.user), merchantId, id, meta);
  }

  @RequireMerchantPermission('webhooks', 'view')
  @Get('deliveries')
  deliveriesList(@PanelMerchant() merchantId: string, @Query(new ZodPipe(deliveryQuerySchema)) q: DeliveryQuery) {
    return this.deliveries.list({ ...q, merchantId });
  }

  @RequireMerchantPermission('webhooks', 'edit')
  @Post('deliveries/:id/retry')
  retry(@CurrentAuth() auth: AuthContext, @PanelMerchant() merchantId: string, @Param('id') id: string, @Meta() meta: RequestMeta) {
    return this.deliveries.retry(actorFor(auth.user), id, meta, merchantId);
  }
}
