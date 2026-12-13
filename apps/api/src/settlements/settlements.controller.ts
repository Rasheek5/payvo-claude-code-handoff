import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import {
  markSettlementFailedSchema,
  markSettlementPaidSchema,
  settlementListQuerySchema,
  type MarkSettlementPaid,
  type SettlementListQuery,
} from '@payvo/schemas';
import type { z } from 'zod';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, RequirePermission, type AuthContext } from '../auth/guards.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { SettlementsService } from './settlements.service.js';

@Controller('admin/settlements')
export class SettlementsController {
  constructor(private readonly settlements: SettlementsService) {}

  @RequirePermission('settlements', 'view')
  @Get()
  list(@Query(new ZodPipe(settlementListQuerySchema)) q: SettlementListQuery) {
    return this.settlements.list(q);
  }

  @RequirePermission('settlements', 'view')
  @Get(':id')
  get(@Param('id') id: string) {
    return this.settlements.get(id);
  }

  /** Full account number for the transfer: edit access only, audited. */
  @RequirePermission('settlements', 'edit')
  @Get(':id/bank-details')
  bankDetails(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Meta() meta: RequestMeta) {
    return this.settlements.bankDetails(id, actorFor(auth.user), meta);
  }

  @RequirePermission('settlements', 'edit')
  @Post(':id/mark-paid')
  @HttpCode(200)
  markPaid(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body(new ZodPipe(markSettlementPaidSchema)) body: MarkSettlementPaid, @Meta() meta: RequestMeta) {
    return this.settlements.markPaid(id, body, actorFor(auth.user), meta);
  }

  @RequirePermission('settlements', 'edit')
  @Post(':id/mark-failed')
  @HttpCode(200)
  markFailed(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(markSettlementFailedSchema)) body: z.output<typeof markSettlementFailedSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.settlements.markFailed(id, body.reason, actorFor(auth.user), meta);
  }
}
