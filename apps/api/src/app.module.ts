import { Module } from '@nestjs/common';
import { ApiKeysModule } from './api-keys/api-keys.module.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { BillingModule } from './billing/billing.module.js';
import { CheckoutModule } from './checkout/checkout.module.js';
import { CoreModule } from './core/core.module.js';
import { SecurityModule } from './security/security.module.js';
import { RateLimitModule } from './rate-limit/rate-limit.module.js';
import { HealthController } from './health.controller.js';
import { SettingsModule } from './settings/settings.module.js';
import { PrivacyModule } from './privacy/privacy.module.js';
import { InsightsModule } from './insights/insights.module.js';
import { MandatesModule } from './mandates/mandates.module.js';
import { MerchantTeamModule } from './merchant-team/merchant-team.module.js';
import { ProfileModule } from './merchant-profile/profile.module.js';
import { SandboxModule } from './sandbox/sandbox.module.js';
import { MerchantsModule } from './merchants/merchants.module.js';
import { OnboardingModule } from './onboarding/onboarding.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { RefundsModule } from './refunds/refunds.module.js';
import { RiskModule } from './risk/risk.module.js';
import { SettlementsModule } from './settlements/settlements.module.js';
import { RoutingModule } from './routing/routing.module.js';
import { StorageModule } from './storage/storage.module.js';
import { TeamModule } from './team/team.module.js';
import { VendorsModule } from './vendors/vendors.module.js';
import { WebhooksModule } from './webhooks/webhooks.module.js';

@Module({
  imports: [
    CoreModule,
    // Before AuthModule: its guard runs first, so floods are refused before any session lookup.
    RateLimitModule,
    SecurityModule,
    SettingsModule,
    AuthModule,
    TeamModule,
    MerchantsModule,
    MerchantTeamModule,
    ProfileModule,
    SandboxModule,
    ApiKeysModule,
    AuditModule,
    VendorsModule,
    RoutingModule,
    WebhooksModule,
    PaymentsModule,
    CheckoutModule,
    StorageModule,
    OnboardingModule,
    BillingModule,
    RefundsModule,
    RiskModule,
    MandatesModule,
    SettlementsModule,
    InsightsModule,
    PrivacyModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
