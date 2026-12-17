import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module.js';
import { MerchantRiskReviewsController, MerchantRiskRulesController, RiskReviewsController, RiskRulesController, RiskSettingsController } from './risk.controller.js';
import { RiskSettingsService } from './risk-settings.service.js';
import { RiskReviewsService } from './risk-reviews.service.js';
import { RiskRulesService } from './risk-rules.service.js';

/** Risk Rules and the payment review queue. RiskEngine itself runs inside PaymentsModule. */
@Module({
  imports: [PaymentsModule],
  controllers: [RiskSettingsController, RiskRulesController, RiskReviewsController, MerchantRiskReviewsController, MerchantRiskRulesController],
  providers: [RiskRulesService, RiskReviewsService, RiskSettingsService],
})
export class RiskModule {}
