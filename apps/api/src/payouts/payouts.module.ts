import { Module } from '@nestjs/common';
import { VendorsModule } from '../vendors/vendors.module.js';
import { PayoutAdapterRegistry } from './adapters/payout-adapter-registry.js';
import { RazorpayXPayoutAdapter } from './adapters/razorpayx.payout-adapter.js';
import { SimulatorPayoutAdapter } from './adapters/simulator.payout-adapter.js';
import { PayoutProvidersController } from './payout-providers.controller.js';
import { PayoutProvidersService } from './payout-providers.service.js';

/** Payout providers: how Payvo sends settlements. VendorsModule gives the outbound HTTP seam. */
@Module({
  imports: [VendorsModule],
  controllers: [PayoutProvidersController],
  providers: [PayoutProvidersService, PayoutAdapterRegistry, RazorpayXPayoutAdapter, SimulatorPayoutAdapter],
  exports: [PayoutProvidersService],
})
export class PayoutsModule {}
