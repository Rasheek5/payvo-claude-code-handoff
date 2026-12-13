import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { riskDecisionSchema, riskQueueQuerySchema, riskRuleInputSchema, type RiskDecision } from '@payvo/schemas';
import type { z } from 'zod';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, RequirePermission, type AuthContext } from '../auth/guards.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { RiskReviewsService } from './risk-reviews.service.js';
import { RiskRulesService } from './risk-rules.service.js';

type RuleInput = z.output<typeof riskRuleInputSchema>;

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
