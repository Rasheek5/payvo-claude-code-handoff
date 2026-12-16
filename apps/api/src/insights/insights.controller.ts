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
import { CurrentAuth, PanelMerchant, RequireMerchantPermission, RequirePermission, type AuthContext } from '../auth/guards.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { InsightsService } from './insights.service.js';
import { LiveService } from './live.service.js';
import { ReportsService, type Report } from './reports.service.js';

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

/** Merchant panel → Dashboard, Live Activity and Analytics: the signed-in merchant's own figures. */
@Controller('merchant/insights')
export class MerchantInsightsController {
  constructor(
    private readonly insights: InsightsService,
    private readonly live: LiveService,
  ) {}

  @RequireMerchantPermission('dashboard', 'view')
  @Get('dashboard')
  dashboard(@PanelMerchant() merchantId: string, @Query(new ZodPipe(insightsQuerySchema)) q: InsightsQuery) {
    return this.insights.merchantDashboard(q, merchantId);
  }

  @RequireMerchantPermission('live', 'view')
  @Get('live')
  feed(@PanelMerchant() merchantId: string, @Query(new ZodPipe(liveQuerySchema)) q: LiveQuery) {
    return this.live.feed(q, merchantId);
  }

  @RequireMerchantPermission('analytics', 'view')
  @Get('analytics')
  analytics(@PanelMerchant() merchantId: string, @Query(new ZodPipe(analyticsQuerySchema)) q: AnalyticsQuery) {
    return this.insights.analytics(q, merchantId);
  }
}

/** A CSV download. `X-Report-Rows` / `X-Report-Truncated` tell the page what it got. */
function sendCsv(reply: FastifyReply, report: Report) {
  return reply
    .header('content-type', 'text/csv; charset=utf-8')
    .header('content-disposition', `attachment; filename="${report.filename}"`)
    .header('cache-control', 'no-store')
    .header('x-report-rows', String(report.rows))
    .header('x-report-truncated', String(report.truncated))
    .send(report.csv);
}

type ReportTypeParam = ReturnType<typeof reportTypeSchema.parse>;

@Controller('admin/reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @RequirePermission('reports', 'view')
  @Get(':type')
  async export(
    @CurrentAuth() auth: AuthContext,
    @Param('type', new ZodPipe(reportTypeSchema)) type: ReportTypeParam,
    @Query(new ZodPipe(reportQuerySchema)) q: ReportQuery,
    @Meta() meta: RequestMeta,
    @Res() reply: FastifyReply,
  ) {
    return sendCsv(reply, await this.reports.export(type, q, actorFor(auth.user), meta));
  }
}

/** Merchant panel → Reports: the same exports, always only the merchant's own rows. */
@Controller('merchant/reports')
export class MerchantReportsController {
  constructor(private readonly reports: ReportsService) {}

  @RequireMerchantPermission('reports', 'view')
  @Get(':type')
  async export(
    @CurrentAuth() auth: AuthContext,
    @PanelMerchant() merchantId: string,
    @Param('type', new ZodPipe(reportTypeSchema)) type: ReportTypeParam,
    @Query(new ZodPipe(reportQuerySchema)) q: ReportQuery,
    @Meta() meta: RequestMeta,
    @Res() reply: FastifyReply,
  ) {
    return sendCsv(reply, await this.reports.export(type, { ...q, merchantId }, actorFor(auth.user), meta));
  }
}
