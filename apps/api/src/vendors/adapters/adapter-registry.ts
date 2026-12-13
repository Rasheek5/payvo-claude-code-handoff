import { Injectable } from '@nestjs/common';
import type { VendorAdapterId } from '@payvo/schemas';
import { RazorpayAdapter } from './razorpay.adapter.js';
import { SimulatorAdapter } from './simulator.adapter.js';
import { StripeAdapter } from './stripe.adapter.js';
import type { VendorAdapter } from './vendor-adapter.js';

@Injectable()
export class AdapterRegistry {
  private readonly adapters: Record<VendorAdapterId, VendorAdapter>;

  constructor(stripe: StripeAdapter, razorpay: RazorpayAdapter, simulator: SimulatorAdapter) {
    this.adapters = { stripe, razorpay, simulator };
  }

  get(id: VendorAdapterId): VendorAdapter {
    return this.adapters[id];
  }
}
