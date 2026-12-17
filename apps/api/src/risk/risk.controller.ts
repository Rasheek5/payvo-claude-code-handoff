import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { autoApproveSettingsSchema, riskDecisionSchema, riskQueueQuerySchema, riskRuleInputSchema, type AutoApproveSettings, type RiskDecision } from '@payvo/schemas';
import type { z } from 'zod';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, PanelMerchant, RequireMerchantPermission, RequirePermission, type AuthContext, RequireStepUp } from '../auth/guards.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { RiskReviewsService } from './risk-reviews.service.js';
import { RiskRulesService } from './risk-rules.service.js';
import { RiskSettingsService } from './risk-settings.service.js';

type RuleInput = z.output<typeof riskRuleInputSchema>;

/** Auto-approve limits: shown on Confirmations → Payments, changed by whoever edits risk policy. */
@Controller('admin/risk-settings/auto-approve')
export class RiskSettingsController {
  constructor(private readonly settings: RiskSettingsService) {}

  @RequirePermission('confirmations', 'view')
  @Get()
  get() {
    return this.settings.get();
  }

  @RequirePermission('risk', 'edit')
  @RequireStepUp()
  @Put()
  update(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(autoApproveSettingsSchema)) body: AutoApproveSettings, @Meta() meta: RequestMeta) {
    return this.settings.update(body, actorFor(auth.user), meta);
  }
}

@Controller('admin/risk-rules')
export class RiskRulesController {
  constructor(private readonly rules: RiskRulesService) {}

  @RequirePermission('risk', 'view')
  @Get()
  list() {
    return this.rules.list();
  }

  @RequirePermission('risk', 'edit')
  @Post()
  create(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(riskRuleInputSchema)) body: RuleInput, @Meta() meta: RequestMeta) {
    return this.rules.create(body, actorFor(auth.user), meta);
  }

  @RequirePermission('risk', 'edit')
  @Put(':id')
  update(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body(new ZodPipe(riskRuleInputSchema)) body: RuleInput, @Meta() meta: RequestMeta) {
    return this.rules.update(id, body, actorFor(auth.user), meta);
  }

  @RequirePermission('risk', 'edit')
  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Meta() meta: RequestMeta) {
    return this.rules.remove(id, actorFor(auth.user), meta);
  }
}

/** Confirmations → Payments (the review queue). */
@Controller('admin/risk-reviews')
export class RiskReviewsController {
  constructor(private readonly reviews: RiskReviewsService) {}

  @RequirePermission('confirmations', 'view')
  @Get()
  queue(@Query(new ZodPipe(riskQueueQuerySchema)) q: z.output<typeof riskQueueQuerySchema>) {
    return this.reviews.queue(q.filter);
  }

  @RequirePermission('confirmations', 'edit')
  @Post(':paymentId')
  @HttpCode(200)
  decide(@CurrentAuth() auth: AuthContext, @Param('paymentId') id: string, @Body(new ZodPipe(riskDecisionSchema)) body: RiskDecision, @Meta() meta: RequestMeta) {
    return this.reviews.decide(id, body, actorFor(auth.user), auth.user.fullName ?? auth.user.email, meta);
  }
}

/** Merchant panel → Confirmations → Rules: the merchant's own risk rules, alongside Payvo's. */
@Controller('merchant/risk-rules')
export class MerchantRiskRulesController {
  constructor(private readonly rules: RiskRulesService) {}

  @RequireMerchantPermission('confirmations', 'view')
  @Get()
  list(@PanelMerchant() merchantId: string) {
    return this.rules.list(merchantId);
  }

  @RequireMerchantPermission('confirmations', 'edit')
  @Post()
  create(@CurrentAuth() auth: AuthContext, @PanelMerchant() merchantId: string, @Body(new ZodPipe(riskRuleInputSchema)) body: RuleInput, @Meta() meta: RequestMeta) {
    return this.rules.create(body, actorFor(auth.user), meta, merchantId);
  }

  @RequireMerchantPermission('confirmations', 'edit')
  @Put(':id')
  update(@CurrentAuth() auth: AuthContext, @PanelMerchant() merchantId: string, @Param('id') id: string, @Body(new ZodPipe(riskRuleInputSchema)) body: RuleInput, @Meta() meta: RequestMeta) {
    return this.rules.update(id, body, actorFor(auth.user), meta, merchantId);
  }

  @RequireMerchantPermission('confirmations', 'edit')
  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentAuth() auth: AuthContext, @PanelMerchant() merchantId: string, @Param('id') id: string, @Meta() meta: RequestMeta) {
    return this.rules.remove(id, actorFor(auth.user), meta, merchantId);
  }
}

/** Merchant panel → Confirmations: the merchant's own held payments. It approves those only its own rules held. */
@Controller('merchant/risk-reviews')
export class MerchantRiskReviewsController {
  constructor(private readonly reviews: RiskReviewsService) {}

  @RequireMerchantPermission('confirmations', 'view')
  @Get()
  queue(@PanelMerchant() merchantId: string, @Query(new ZodPipe(riskQueueQuerySchema)) q: z.output<typeof riskQueueQuerySchema>) {
    return this.reviews.queue(q.filter, merchantId);
  }

  @RequireMerchantPermission('confirmations', 'edit')
  @Post(':paymentId')
  @HttpCode(200)
  decide(
    @CurrentAuth() auth: AuthContext,
    @PanelMerchant() merchantId: string,
    @Param('paymentId') id: string,
    @Body(new ZodPipe(riskDecisionSchema)) body: RiskDecision,
    @Meta() meta: RequestMeta,
  ) {
    return this.reviews.decide(id, body, actorFor(auth.user), auth.user.fullName ?? auth.user.email, meta, merchantId);
  }
}
