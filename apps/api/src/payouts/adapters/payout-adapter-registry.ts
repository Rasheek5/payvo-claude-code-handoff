import { Injectable } from '@nestjs/common';
import type { PayoutAdapterId } from '@payvo/schemas';
import type { PayoutAdapter } from './payout-adapter.js';
import { RazorpayXPayoutAdapter } from './razorpayx.payout-adapter.js';
import { SimulatorPayoutAdapter } from './simulator.payout-adapter.js';

@Injectable()
export class PayoutAdapterRegistry {
  private readonly adapters: Record<PayoutAdapterId, PayoutAdapter>;

  constructor(razorpayx: RazorpayXPayoutAdapter, simulator: SimulatorPayoutAdapter) {
    this.adapters = { razorpayx, simulator };
  }

  get(id: PayoutAdapterId): PayoutAdapter {
    return this.adapters[id];
  }
}
