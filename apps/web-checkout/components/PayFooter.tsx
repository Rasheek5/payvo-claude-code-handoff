export const PAY_FORM = 'pay-form';

/** Sticky footer. The button submits the active screen's form (`form` attribute), so each screen owns its submit logic. */
export function PayFooter({
  label,
  disabled,
  loading,
}: {
  label: string;
  disabled: boolean;
  loading: boolean;
}) {
  return (
    <footer className="co-footer">
      <button
        type="submit"
        form={PAY_FORM}
        className={`pay-btn${loading ? ' loading' : ''}`}
        disabled={disabled || loading}
        aria-busy={loading}
      >
        <div className="pspin" />
        <span className="plbl">{label}</span>
      </button>
      <div className="footer-security">
        <span className="footer-lock">🔒</span>256-bit SSL · Powered by Payvo
      </div>
    </footer>
  );
}
