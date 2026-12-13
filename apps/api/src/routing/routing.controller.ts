import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { methodSettingSchema, routeQuerySchema, routingRuleSchema, type RouteQuery } from '@payvo/schemas';
import type { z } from 'zod';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, RequirePermission, type AuthContext } from '../auth/guards.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { PaymentMethodsService } from './payment-methods.service.js';
import { RoutingService } from './routing.service.js';

type RuleBody = z.output<typeof routingRuleSchema>;

@Controller('admin/routing')
export class RoutingController {
  constructor(private readonly routing: RoutingService) {}

  @RequirePermission('mapper', 'view')
  @Get('rules')
  list() {
    return this.routing.list();
  }

  @RequirePermission('mapper', 'edit')
  @Post('rules')
  create(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(routingRuleSchema)) body: RuleBody, @Meta() meta: RequestMeta) {
    return this.routing.create(actorFor(auth.user), body, meta);
  }

  @RequirePermission('mapper', 'edit')
  @Put('rules/:id')
  update(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body(new ZodPipe(routingRuleSchema)) body: RuleBody, @Meta() meta: RequestMeta) {
    return this.routing.update(actorFor(auth.user), id, body, meta);
  }

  @RequirePermission('mapper', 'edit')
  @Delete('rules/:id')
  @HttpCode(204)
  async remove(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Meta() meta: RequestMeta) {
    await this.routing.remove(actorFor(auth.user), id, meta);
  }

  /** "Test route": which vendors a payment would go to right now, and why others were skipped. */
  @RequirePermission('mapper', 'view')
  @Get('resolve')
  resolve(@Query(new ZodPipe(routeQuerySchema)) q: RouteQuery) {
    return this.routing.resolve(q);
  }
}

@Controller('admin/payment-methods')
export class PaymentMethodsController {
  constructor(private readonly methods: PaymentMethodsService) {}

  @RequirePermission('methods', 'view')
  @Get()
  list() {
    return this.methods.list();
  }

  @RequirePermission('methods', 'edit')
  @Put()
  set(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(methodSettingSchema)) body: z.output<typeof methodSettingSchema>, @Meta() meta: RequestMeta) {
    return this.methods.set(actorFor(auth.user), body.country, body.method, body.enabled, meta);
  }
}
