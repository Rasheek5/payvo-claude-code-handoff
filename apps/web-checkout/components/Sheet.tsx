import type { ReactNode } from 'react';

/** Page background + the checkout sheet (bottom sheet on mobile, centred card on larger screens). */
export function Sheet({ children }: { children: ReactNode }) {
  return (
    <div className="page-bg">
      <div className="checkout-outer">
        <main className="checkout-sheet" aria-label="Checkout">
          <div className="handle" />
          {children}
        </main>
      </div>
    </div>
  );
}
