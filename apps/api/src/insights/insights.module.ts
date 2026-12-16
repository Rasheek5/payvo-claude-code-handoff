import { Module } from '@nestjs/common';
import { InsightsController, MerchantInsightsController, MerchantReportsController, ReportsController } from './insights.controller.js';
import { InsightsService } from './insights.service.js';
import { LiveService } from './live.service.js';
import { Metrics } from './metrics.js';
import { ReportsService } from './reports.service.js';

/** Dashboard, Live Activity, Analytics and Reports: read-only views over payments and billing. */
@Module({
  controllers: [InsightsController, MerchantInsightsController, ReportsController, MerchantReportsController],
  providers: [Metrics, InsightsService, LiveService, ReportsService],
})
export class InsightsModule {}
