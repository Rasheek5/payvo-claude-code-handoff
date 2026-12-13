'use client';
import { useState } from 'react';
import {
  RISK_ACTION_LABELS,
  describeCondition,
  type RiskRuleView,
} from '@payvo/schemas';
import { Button, Card, ConfirmDialog, Toast, Toggle, formatDate, useToast } from '@payvo/ui';
import { riskColour } from '@/lib/insights-format';
import { useApiAction } from '@/lib/use-api-action';
import { RuleModal } from './RuleModal';

type Editing = { rule: RiskRuleView | null } | null;

export function RiskRulesView({ rules, editable }: { rules: RiskRuleView[]; editable: boolean }) {
  const run = useApiAction();
  const [editing, setEditing] = useState<Editing>(null);
  const [deleting, setDeleting] = useState<RiskRuleView | null>(null);
  const [toast, showToast] = useToast();

  async function setActive(rule: RiskRuleView, active: boolean) {
    const { id: _id, matches30d: _m, updatedAt: _u, ...input } = rule;
    const res = await run('PUT', `/admin/risk-rules/${rule.id}`, { ...input, active });
    showToast(res.ok ? `${rule.name} ${active ? 'turned on' : 'turned off'}` : res.error.message);
  }

  return (
    <>
      <Card
        title="Rules"
        subtitle={`${rules.filter((r) => r.active).length} of ${rules.length} on`}
        actions={
          editable && (
            <Button onClick={() => setEditing({ rule: null })}>+ Add Rule</Button>
          )
        }
      >
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Rule</th>
                <th>When all of these match</th>
                <th>Action</th>
                <th>Score</th>
                <th>Matches (30 days)</th>
                <th>On</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.id}>
                  <td className="td-bold">
                    {r.name}
                    <div className="td-sub">Updated {formatDate(r.updatedAt)}</div>
                  </td>
                  <td>
                    <div className="rule-conds">
                      {r.conditions.map((c) => (
                        <span key={c.type} className="cond-pill">
                          {describeCondition(c)}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td>
                    <span className={`badge ${r.action === 'block' ? 'b-red' : 'b-amber'}`}>{RISK_ACTION_LABELS[r.action]}</span>
                  </td>
                  <td className="mono" style={{ color: riskColour(r.score), fontWeight: 600 }}>
                    {r.score}
                  </td>
                  <td className="mono">{r.matches30d}</td>
                  <td>
                    <Toggle checked={r.active} label={`Rule ${r.name}`} disabled={!editable} onChange={(on) => void setActive(r, on)} />
                  </td>
                  <td className="td-actions">
                    {editable && (
                      <>
                        <Button size="sm" variant="default" onClick={() => setEditing({ rule: r })}>
                          Edit
                        </Button>
                        <Button size="sm" variant="danger-soft" onClick={() => setDeleting(r)}>
                          Delete
                        </Button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
              {rules.length === 0 && (
                <tr>
                  <td colSpan={7} className="tbl-empty">
                    No risk rules yet: every payment goes straight to its vendor.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {editing && (
        <RuleModal
          rule={editing.rule}
          onClose={() => setEditing(null)}
          onDone={(name) => {
            setEditing(null);
            showToast(editing.rule ? `${name} saved` : `${name} added`);
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={`Delete “${deleting.name}”?`}
          confirmLabel="Delete Rule"
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            const res = await run('DELETE', `/admin/risk-rules/${deleting.id}`);
            if (!res.ok) return res.error.message;
            showToast(`${deleting.name} deleted`);
            setDeleting(null);
          }}
        >
          New payments are no longer checked against it. Payments it already held stay in the review queue.
        </ConfirmDialog>
      )}
      <Toast message={toast} />
    </>
  );
}
