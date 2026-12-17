import { formatAmount, type PublicCheckoutView } from '@payvo/schemas';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z0-9]/.test(w))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || 'P';

export function CheckoutHeader({
  session,
  onClose,
}: {
  session: PublicCheckoutView;
  onClose: (() => void) | null;
}) {
  const { merchant } = session;
  return (
    <header className="co-header">
      <div className="co-merchant-row">
        <div className={`co-merchant-logo${merchant.logoUrl ? ' has-img' : ''}`} aria-hidden>
          {/* eslint-disable-next-line @next/next/no-img-element -- the merchant's own upload, via the API proxy */}
          {merchant.logoUrl ? <img src={merchant.logoUrl} alt="" /> : initials(merchant.name)}
        </div>
        <div>
          <div className="co-merchant-name">{merchant.name}</div>
          {merchant.website && <div className="co-merchant-url">{merchant.website}</div>}
        </div>
        <div className="co-secure">
          <div className="co-secure-dot" />
          Secured by Payvo
        </div>
        {onClose && (
          <button
            type="button"
            className="co-close"
            onClick={onClose}
            aria-label={`Cancel and return to ${merchant.name}`}
          >
            ✕
          </button>
        )}
      </div>
      <div className="co-amount-row">
        <div className="co-currency">{session.currency}</div>
        <div className="co-amount" data-testid="checkout-amount">
          {formatAmount(session.amount, session.currency)}
        </div>
      </div>
      <div className="co-order">
        Order <span>#{session.reference}</span>
        {session.description && ` · ${session.description}`}
      </div>
    </header>
  );
}
