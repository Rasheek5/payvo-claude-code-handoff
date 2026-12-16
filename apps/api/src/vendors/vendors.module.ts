import { Module } from '@nestjs/common';
import { AdapterRegistry } from './adapters/adapter-registry.js';
import { RazorpayAdapter } from './adapters/razorpay.adapter.js';
import { SimulatorAdapter } from './adapters/simulator.adapter.js';
import { StripeAdapter } from './adapters/stripe.adapter.js';
import { FetchVendorHttp, VendorHttp } from './adapters/vendor-http.js';
import { HealthCheckScheduler } from './health-check-scheduler.js';
import { VendorCredentialsService } from './vendor-credentials.service.js';
import { VendorSecrets } from './vendor-secrets.service.js';
import { VendorsController } from './vendors.controller.js';
import { VendorsService } from './vendors.service.js';

@Module({
  controllers: [VendorsController],
  providers: [
    VendorsService,
    VendorCredentialsService,
    VendorSecrets,
    HealthCheckScheduler,
    AdapterRegistry,
    StripeAdapter,
    RazorpayAdapter,
    SimulatorAdapter,
    { provide: VendorHttp, useClass: FetchVendorHttp },
  ],
  exports: [AdapterRegistry, VendorSecrets, VendorHttp],
})
export class VendorsModule {}
