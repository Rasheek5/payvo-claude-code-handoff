'use client';
import { api } from '@payvo/ui/auth';
import { useState } from 'react';

/** Starts (or reuses) a hosted checkout session for the invoice and goes there. */
export function PayInvoiceButton({ invoiceId, label }: { invoiceId: string; label: string }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pay = async () => {
    setLoading(true);
    setError(null);
    const res = await api<{ url: string }>('POST', `/billing/invoices/${encodeURIComponent(invoiceId)}/pay`);
    if (res.ok) {
      window.location.assign(res.data.url);
      return;
    }
    setLoading(false);
    setError(res.error.message);
  };

  return (
    <>
      {error && (
        <div className="fail-reason" role="alert">
          {error}
        </div>
      )}
      <button
        type="button"
        className={`pay-btn${loading ? ' loading' : ''}`}
        onClick={pay}
        disabled={loading}
        aria-busy={loading}
      >
        <div className="pspin" />
        <span className="plbl">{label}</span>
      </button>
    </>
  );
}
