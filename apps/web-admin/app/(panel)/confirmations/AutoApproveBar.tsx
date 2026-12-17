'use client';
import { useState, type FormEvent } from 'react';
import { formatMoney, type AutoApproveSettings, type Currency } from '@payvo/schemas';
import { Alert, Button, Modal, TextField, Toast, Toggle, parseAmount, toInput, useToast } from '@payvo/ui';
import { useApiAction } from '@payvo/ui/views';
import { BILLING_CURRENCIES } from '@/lib/billing-format';

const ENDPOINT = '/admin/risk-settings/auto-approve';

/**
 * Prototype: "Auto-approve below $500" on Confirmations. Limits are per currency (no FX). A
 * payment only Payvo's rules would hold goes straight to its vendor when it is below its limit.
 */
export function AutoApproveBar({ settings, editable }: { settings: AutoApproveSettings; editable: boolean }) {
  const run = useApiAction();
  const [editing, setEditing] = useState(false);
  const [toast, showToast] = useToast();
  const limits = Object.entries(settings.limits) as [Currency, number][];
  const summary = limits.length ? `below ${limits.map(([c, v]) => formatMoney(v, c)).join(', ')}` : 'no limits set';

  async function toggle(enabled: boolean) {
    if (enabled && !limits.length) return setEditing(true);
    const res = await run('PUT', ENDPOINT, { ...settings, enabled });
    showToast(res.ok ? `Auto-approve ${enabled ? 'on' : 'off'}` : res.error.message);
  }

  return (
    <div className="auto-approve">
      <Toggle checked={settings.enabled} onChange={toggle} disabled={!editable} label="Auto-approve" />
      <strong>Auto-approve</strong>
      <span className="td-sub">
        {settings.enabled ? `Payments held only by Payvo's rules go through when ${summary}.` : `Off: every held payment waits for review (${summary}).`}
      </span>
      {editable && (
        <Button variant="ghost" className="btn-sm" onClick={() => setEditing(true)}>
          Edit limits
        </Button>
      )}
      {editing && (
        <LimitsModal
          settings={settings}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            showToast('Auto-approve limits saved');
          }}
        />
      )}
      <Toast message={toast} />
    </div>
  );
}

function LimitsModal({ settings, onClose, onSaved }: { settings: AutoApproveSettings; onClose: () => void; onSaved: () => void }) {
  const run = useApiAction();
  const [text, setText] = useState(() => Object.fromEntries(BILLING_CURRENCIES.map((c) => [c, toInput(settings.limits[c], c)])) as Record<Currency, string>);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    const limits: Partial<Record<Currency, number>> = {};
    for (const c of BILLING_CURRENCIES) {
      const minor = parseAmount(text[c], c);
      if (minor === null) continue;
      if (!(minor > 0)) return setError(`Enter a valid ${c} amount, or leave it blank`);
      limits[c] = minor;
    }
    setBusy(true);
    // Saving limits turns auto-approve on; clearing every limit turns it off.
    const res = await run('PUT', ENDPOINT, { enabled: Object.keys(limits).length > 0, limits });
    setBusy(false);
    if (res.ok) onSaved();
    else setError(res.error.message);
  }

  return (
    <Modal
      title="Auto-approve limits"
      subtitle="Per currency: a held payment below its limit goes through. Leave a currency blank to always review it."
      onClose={onClose}
      dismissible={!busy}
    >
      <form className="modal-body" onSubmit={save} noValidate>
        {error && <Alert tone="err">{error}</Alert>}
        <div className="field-row">
          {BILLING_CURRENCIES.map((c) => (
            <TextField key={c} label={`${c} limit`} inputMode="decimal" placeholder="No limit" value={text[c]} onChange={(e) => setText({ ...text, [c]: e.target.value })} />
          ))}
        </div>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Save limits
          </Button>
        </div>
      </form>
    </Modal>
  );
}
