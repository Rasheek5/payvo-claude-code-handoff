import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module.js';
import { MerchantRiskReviewsController, MerchantRiskRulesController, RiskReviewsController, RiskRulesController } from './risk.controller.js';
import { RiskReviewsService } from './risk-reviews.service.js';
import { RiskRulesService } from './risk-rules.service.js';

/** Risk Rules and the payment review queue. RiskEngine itself runs inside PaymentsModule. */
@Module({
  imports: [PaymentsModule],
  controllers: [RiskRulesController, RiskReviewsController, MerchantRiskReviewsController, MerchantRiskRulesController],
  providers: [RiskRulesService, RiskReviewsService],
})
export class RiskModule {}
