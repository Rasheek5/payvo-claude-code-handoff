'use client';
import { useState } from 'react';
import { formatMoney, type AutoApproveSettings, type Currency } from '@payvo/schemas';
import { Button, Toast, Toggle, useToast } from '@payvo/ui';
import { useApiAction } from '@payvo/ui/views';
import { CurrencyAmountsModal } from '@/components/CurrencyAmountsModal';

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
        <CurrencyAmountsModal
          title="Auto-approve limits"
          subtitle="Per currency: a held payment below its limit goes through. Leave a currency blank to always review it."
          fieldLabel="limit"
          blank="No limit"
          saveLabel="Save limits"
          initial={settings.limits}
          onClose={() => setEditing(false)}
          onSave={async (limits) => {
            // Saving limits turns auto-approve on; clearing every limit turns it off.
            const res = await run('PUT', ENDPOINT, { enabled: Object.keys(limits).length > 0, limits });
            if (!res.ok) return res.error.message;
            setEditing(false);
            showToast('Auto-approve limits saved');
          }}
        />
      )}
      <Toast message={toast} />
    </div>
  );
}
