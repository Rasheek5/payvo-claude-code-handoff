'use client';
import { useState } from 'react';
import {
  COUNTRY_FLAGS,
  COUNTRY_NAMES,
  PAYMENT_METHOD_INFO,
  countrySchema,
  type Country,
  type RoutingRuleView,
  type VendorSummary,
} from '@payvo/schemas';
import { Button, ConfirmDialog, PageHeader, Toast, Toggle, useToast } from '@payvo/ui';
import { useApiAction } from '@/lib/use-api-action';
import { RuleModal } from './RuleModal';
import { TestRouteModal } from './TestRouteModal';

type Dialog =
  | { kind: 'add' }
  | { kind: 'edit'; rule: RoutingRuleView }
  | { kind: 'delete'; rule: RoutingRuleView }
  | { kind: 'test' }
  | null;

/** Mapper = routing rules, drawn in the prototype's mapper style: payment → primary vendor, fallback. */
export function MapperView({
  rules,
  vendors,
  editable,
}: {
  rules: RoutingRuleView[];
  vendors: VendorSummary[];
  editable: boolean;
}) {
  const run = useApiAction();
  const [country, setCountry] = useState<Country | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [toast, showToast] = useToast(4000);
  const visible = rules.filter((r) => !country || r.country === country);
  const close = () => setDialog(null);

  async function setEnabled(rule: RoutingRuleView, enabled: boolean) {
    const res = await run('PUT', `/admin/routing/rules/${rule.id}`, {
      country: rule.country,
      method: rule.method,
      currency: rule.currency,
      primaryVendorId: rule.primary.id,
      fallbackVendorId: rule.fallback?.id ?? null,
      enabled,
    });
    showToast(res.ok ? `Rule ${enabled ? 'enabled' : 'disabled'}` : res.error.message);
  }

  return (
    <>
      <PageHeader
        title="Vendor Mapper"
        subtitle="Route each country, payment method and currency to a vendor, with a fallback."
        actions={
          <>
            <Button variant="default" onClick={() => setDialog({ kind: 'test' })}>
              Test route
            </Button>
            {editable && <Button onClick={() => setDialog({ kind: 'add' })}>+ Add Rule</Button>}
          </>
        }
      />
      <div className="mapper-wrap">
        <div className="mapper-toolbar">
          <div className="mtabs" role="group" aria-label="Filter by country">
            {[null, ...countrySchema.options].map((c) => (
              <button
                key={c ?? 'all'}
                type="button"
                className={`mtab${c === country ? ' active' : ''}`}
                aria-pressed={c === country}
                onClick={() => setCountry(c)}
              >
                {c ? `${COUNTRY_FLAGS[c]} ${c}` : 'All'}
              </button>
            ))}
          </div>
          <div className="mapper-toolbar-info">
            {rules.length} {rules.length === 1 ? 'rule' : 'rules'}
          </div>
        </div>
        <div className="mapper-body">
          <div className="mapper-grid mapper-hdr" aria-hidden>
            <div className="mhdr-lbl">Payment</div>
            <div />
            <div className="mhdr-lbl">Primary vendor</div>
            <div className="mhdr-lbl">Fallback</div>
            <div />
          </div>
          <ul className="mrows" aria-label="Routing rules">
            {visible.map((r) => (
              <li
                key={r.id}
                className={`mapper-grid mrow${r.enabled ? '' : ' off'}`}
                aria-label={`${COUNTRY_NAMES[r.country]} ${PAYMENT_METHOD_INFO[r.method].label} ${r.currency}`}
              >
                <div className="mf mf-our">
                  <span>
                    {COUNTRY_FLAGS[r.country]} {r.country} · {PAYMENT_METHOD_INFO[r.method].label}
                  </span>
                  <span className="mf-type">{r.currency}</span>
                </div>
                <div className="marrow" aria-hidden>
                  →
                </div>
                <VendorChip vendor={r.primary} />
                {r.fallback ? (
                  <VendorChip vendor={r.fallback} />
                ) : (
                  <div className="mf mf-none">No fallback</div>
                )}
                <div className="mrow-actions">
                  {editable ? (
                    <>
                      <Toggle
                        checked={r.enabled}
                        onChange={(v) => void setEnabled(r, v)}
                        label={`Rule ${r.country} ${r.method} ${r.currency} enabled`}
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDialog({ kind: 'edit', rule: r })}
                      >
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label="Delete rule"
                        onClick={() => setDialog({ kind: 'delete', rule: r })}
                      >
                        ✕
                      </Button>
                    </>
                  ) : (
                    <span className={`badge ${r.enabled ? 'b-green' : 'b-gray'}`}>
                      {r.enabled ? 'On' : 'Off'}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {visible.length === 0 && (
            <div className="mapper-empty">
              {rules.length
                ? 'No rules for this country.'
                : 'No routing rules yet. Payments cannot be routed until you add one.'}
            </div>
          )}
        </div>
        <div className="mapper-foot">
          <div className="mapper-foot-info">
            {rules.filter((r) => r.fallback).length} with fallback ·{' '}
            {rules.filter((r) => !r.enabled).length} disabled
          </div>
        </div>
      </div>

      {(dialog?.kind === 'add' || dialog?.kind === 'edit') && (
        <RuleModal
          rule={dialog.kind === 'edit' ? dialog.rule : undefined}
          vendors={vendors}
          defaultCountry={country}
          onClose={close}
          onSaved={(msg) => showToast(msg)}
        />
      )}
      {dialog?.kind === 'test' && <TestRouteModal defaultCountry={country} onClose={close} />}
      {dialog?.kind === 'delete' && (
        <ConfirmDialog
          title="Delete routing rule?"
          confirmLabel="Delete rule"
          onClose={close}
          onConfirm={async () => {
            const res = await run('DELETE', `/admin/routing/rules/${dialog.rule.id}`);
            if (!res.ok) return res.error.message;
            showToast('Rule deleted');
          }}
        >
          {COUNTRY_NAMES[dialog.rule.country]} {PAYMENT_METHOD_INFO[dialog.rule.method].label}{' '}
          payments in {dialog.rule.currency} will have no vendor and will fail until a new rule is
          added.
        </ConfirmDialog>
      )}
      <Toast message={toast} />
    </>
  );
}

function VendorChip({ vendor }: { vendor: RoutingRuleView['primary'] }) {
  const active = vendor.status === 'ACTIVE';
  return (
    <div
      className={`mf mf-vendor${active ? '' : ' inactive'}`}
      title={active ? undefined : 'Not active: payments skip this vendor'}
    >
      <span>{vendor.name}</span>
      {!active && <span className="mf-type">{vendor.status.toLowerCase()}</span>}
    </div>
  );
}
