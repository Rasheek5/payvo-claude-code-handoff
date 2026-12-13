import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import {
  analyticsQuerySchema,
  insightsQuerySchema,
  liveQuerySchema,
  reportQuerySchema,
  reportTypeSchema,
  revenueQuerySchema,
  type AnalyticsQuery,
  type InsightsQuery,
  type LiveQuery,
  type ReportQuery,
  type RevenueQuery,
} from '@payvo/schemas';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, RequirePermission, type AuthContext } from '../auth/guards.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { InsightsService } from './insights.service.js';
import { LiveService } from './live.service.js';
import { ReportsService } from './reports.service.js';

@Controller('admin/insights')
export class InsightsController {
  constructor(
    private readonly insights: InsightsService,
    private readonly live: LiveService,
  ) {}

  @RequirePermission('dashboard', 'view')
  @Get('dashboard')
  dashboard(@Query(new ZodPipe(insightsQuerySchema)) q: InsightsQuery) {
    return this.insights.dashboard(q);
  }

  @RequirePermission('live', 'view')
  @Get('live')
  feed(@Query(new ZodPipe(liveQuerySchema)) q: LiveQuery) {
    return this.live.feed(q);
  }

  @RequirePermission('live', 'view')
  @Get('revenue')
  revenue(@Query(new ZodPipe(revenueQuerySchema)) q: RevenueQuery) {
    return this.insights.revenue(q);
  }

  @RequirePermission('analytics', 'view')
  @Get('analytics')
  analytics(@Query(new ZodPipe(analyticsQuerySchema)) q: AnalyticsQuery) {
    return this.insights.analytics(q);
  }
}

@Controller('admin/reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  /** CSV download. `X-Report-Rows` / `X-Report-Truncated` tell the page what it got. */
  @RequirePermission('reports', 'view')
  @Get(':type')
  async export(
    @CurrentAuth() auth: AuthContext,
    @Param('type', new ZodPipe(reportTypeSchema)) type: ReturnType<typeof reportTypeSchema.parse>,
    @Query(new ZodPipe(reportQuerySchema)) q: ReportQuery,
    @Meta() meta: RequestMeta,
    @Res() reply: FastifyReply,
  ) {
    const report = await this.reports.export(type, q, actorFor(auth.user), meta);
    return reply
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="${report.filename}"`)
      .header('cache-control', 'no-store')
      .header('x-report-rows', String(report.rows))
      .header('x-report-truncated', String(report.truncated))
      .send(report.csv);
  }
}
