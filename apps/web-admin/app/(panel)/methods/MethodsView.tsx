'use client';
import { useState } from 'react';
import {
  COUNTRY_FLAGS,
  COUNTRY_NAMES,
  PAYMENT_METHOD_INFO,
  countrySchema,
  type MethodSettingView,
} from '@payvo/schemas';
import { Card, PageHeader, Toast, Toggle, useToast } from '@payvo/ui';
import { useApiAction } from '@/lib/use-api-action';

/** Prototype "Payment Methods": one card per country, a switch per method. */
export function MethodsView({
  settings,
  editable,
}: {
  settings: MethodSettingView[];
  editable: boolean;
}) {
  const run = useApiAction();
  const [toast, showToast] = useToast(4000);
  const [pending, setPending] = useState<string | null>(null);

  async function toggle(s: MethodSettingView, enabled: boolean) {
    const key = `${s.country}:${s.method}`;
    setPending(key);
    const res = await run('PUT', '/admin/payment-methods', {
      country: s.country,
      method: s.method,
      enabled,
    });
    setPending(null);
    const name = `${PAYMENT_METHOD_INFO[s.method].label} in ${COUNTRY_NAMES[s.country]}`;
    showToast(res.ok ? `${name} ${enabled ? 'enabled' : 'disabled'}` : res.error.message);
  }

  return (
    <>
      <PageHeader
        title="Payment Methods"
        subtitle="Enable or disable methods per country. Disabled methods are never offered at checkout."
      />
      <div className="g2">
        {countrySchema.options.map((country) => (
          <Card key={country} title={`${COUNTRY_FLAGS[country]} ${COUNTRY_NAMES[country]}`}>
            <div className="card-body flush">
              {settings
                .filter((s) => s.country === country)
                .map((s) => {
                  const info = PAYMENT_METHOD_INFO[s.method];
                  return (
                    <div key={s.method} className="mtr">
                      <div className="mtr-info">
                        <div className="mtr-flag" aria-hidden>
                          {info.icon}
                        </div>
                        <div>
                          <div className="mtr-name">{info.label}</div>
                          <div className="mtr-type">{info.kind}</div>
                        </div>
                      </div>
                      <div className="mtr-side">
                        <Coverage setting={s} />
                        <Toggle
                          checked={s.enabled}
                          disabled={!editable || pending === `${s.country}:${s.method}`}
                          onChange={(v) => void toggle(s, v)}
                          label={`${info.label} in ${COUNTRY_NAMES[country]}`}
                        />
                      </div>
                    </div>
                  );
                })}
            </div>
          </Card>
        ))}
      </div>
      <Toast message={toast} />
    </>
  );
}

/** Warn when a method is switched on but can't actually be processed. */
function Coverage({ setting: s }: { setting: MethodSettingView }) {
  if (s.vendors.length === 0)
    return <span className={`mtr-note${s.enabled ? ' warn' : ''}`}>No active vendor</span>;
  if (!s.routed)
    return <span className={`mtr-note${s.enabled ? ' warn' : ''}`}>No routing rule</span>;
  return <span className="mtr-note">via {s.vendors.map((v) => v.name).join(', ')}</span>;
}
