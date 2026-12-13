'use client';
import { useState } from 'react';
import {
  COUNTRY_FLAGS,
  COUNTRY_NAMES,
  PAYMENT_METHOD_INFO,
  countrySchema,
  type Country,
  type Currency,
  type PaymentMethod,
  type RouteResolution,
} from '@payvo/schemas';
import { Alert, Button, Modal, ModalBody, SelectField } from '@payvo/ui';
import { api } from '@payvo/ui/auth';
import { SKIP_REASON, currenciesFor, methodsFor } from '@/lib/routing-format';

/** Asks the API which vendors a payment would be sent to right now, and why others were skipped. */
export function TestRouteModal({
  defaultCountry,
  onClose,
}: {
  defaultCountry: Country | null;
  onClose: () => void;
}) {
  const [country, setCountry] = useState<Country>(defaultCountry ?? 'SG');
  const [method, setMethod] = useState<PaymentMethod>(methodsFor(country)[0]!);
  const [currency, setCurrency] = useState<Currency>(currenciesFor(country)[0]!);
  const [result, setResult] = useState<RouteResolution | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /** Any change to the query invalidates the previous result. */
  const update = (change: () => void) => {
    change();
    setResult(null);
  };
  const changeCountry = (c: Country) =>
    update(() => {
      setCountry(c);
      setMethod(methodsFor(c)[0]!);
      setCurrency(currenciesFor(c)[0]!);
    });

  async function test() {
    setBusy(true);
    setError(null);
    const res = await api<RouteResolution>(
      'GET',
      `/admin/routing/resolve?${new URLSearchParams({ country, method, currency })}`,
    );
    setBusy(false);
    if (res.ok) setResult(res.data);
    else setError(res.error.message);
  }

  return (
    <Modal
      title="Test route"
      subtitle="Where would a payment go right now?"
      onClose={onClose}
      footer={
        <>
          <Button variant="default" onClick={onClose}>
            Done
          </Button>
          <Button loading={busy} onClick={() => void test()}>
            Test
          </Button>
        </>
      }
    >
      <ModalBody>
        <SelectField
          label="Country"
          value={country}
          onChange={(e) => changeCountry(e.target.value as Country)}
        >
          {countrySchema.options.map((c) => (
            <option key={c} value={c}>
              {COUNTRY_FLAGS[c]} {COUNTRY_NAMES[c]}
            </option>
          ))}
        </SelectField>
        <div className="field-row">
          <SelectField
            label="Method"
            value={method}
            onChange={(e) => update(() => setMethod(e.target.value as PaymentMethod))}
          >
            {methodsFor(country).map((m) => (
              <option key={m} value={m}>
                {PAYMENT_METHOD_INFO[m].label}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Currency"
            value={currency}
            onChange={(e) => update(() => setCurrency(e.target.value as Currency))}
          >
            {currenciesFor(country).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </SelectField>
        </div>
        {error && <Alert tone="err">{error}</Alert>}
        {result && (
          <div role="status" aria-label="Route result">
            {result.candidates.length === 0 && (
              <Alert tone="warn">This payment can&apos;t be routed.</Alert>
            )}
            <ol className="route-steps">
              {result.candidates.map((c, i) => (
                <li key={c.vendorId} className="route-step ok">
                  <span>
                    {i + 1}. <strong>{c.name}</strong>
                  </span>
                  <span className="why">{c.as === 'primary' ? 'Primary' : 'Fallback'}</span>
                </li>
              ))}
              {result.skipped.map((s, i) => (
                <li key={`${s.vendorId}-${i}`} className="route-step">
                  <span>{s.name ? <s>{s.name}</s> : 'Not routed'}</span>
                  <span className="why">{SKIP_REASON[s.reason]}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </ModalBody>
    </Modal>
  );
}
