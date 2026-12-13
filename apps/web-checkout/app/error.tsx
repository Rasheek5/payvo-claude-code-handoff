'use client';
import { Sheet } from '@/components/Sheet';

export default function CheckoutError({ reset }: { reset: () => void }) {
  return (
    <Sheet>
      <div className="co-body">
        <div className="result-wrap">
          <div className="result-icon icon-expired">⚠</div>
          <h1 className="result-title">Checkout unavailable</h1>
          <p className="result-sub">
            We couldn&apos;t load this checkout. No payment was made. Please try again in a moment.
          </p>
        </div>
      </div>
      <div className="co-footer">
        <button type="button" className="pay-btn" onClick={reset}>
          <span className="plbl">Try again</span>
        </button>
      </div>
    </Sheet>
  );
}
