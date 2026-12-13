'use client';
import { useState } from 'react';
import { CURRENCIES, SETTLEMENT_BANKS, type Country } from '@payvo/schemas';
import { Button, SelectField, TextField } from '@payvo/ui';
import { InfoBox, Opt, Req } from '../labels';
import { nested, newBankAccount, type BankDraft, type Errors } from '../model';

const MAX_ACCOUNTS = 5;
type Draft = { accounts: BankDraft[] };

export function BankStep({
  draft,
  errors,
  country,
  onChange,
  toast,
}: {
  draft: Draft;
  errors: Errors;
  country: Country;
  onChange: (d: Draft) => void;
  toast: (m: string) => void;
}) {
  const list = draft.accounts;
  const update = (id: string, patch: Partial<BankDraft>) =>
    onChange({ accounts: list.map((a) => (a.id === id ? { ...a, ...patch } : a)) });

  return (
    <>
      <InfoBox tone="violet" icon="🔒">
        Payvo verifies each account with a <strong>micro-deposit of $0.01</strong> after approval.
        This takes 1–2 business days and does not require any action from you.
      </InfoBox>
      {errors.accounts && (
        <InfoBox tone="red" icon="⚠">
          {errors.accounts}
        </InfoBox>
      )}

      <div>
        {list.map((a, i) => (
          <BankCard
            key={a.id}
            index={i}
            account={a}
            errors={nested(errors, `accounts.${i}`)}
            onChange={(patch) => update(a.id, patch)}
            onPrimary={() => {
              onChange({ accounts: list.map((x) => ({ ...x, primary: x.id === a.id })) });
              toast(`Bank account ${i + 1} set as primary`);
            }}
            onRemove={() => onChange({ accounts: list.filter((x) => x.id !== a.id) })}
          />
        ))}
      </div>

      {list.length < MAX_ACCOUNTS && (
        <Button
          variant="default"
          className="btn-dashed add-btn-gap"
          onClick={() => {
            onChange({ accounts: [...list, newBankAccount(false, country)] });
            toast(`Bank account ${list.length + 1} added`);
          }}
        >
          + Add Another Bank Account
        </Button>
      )}

      <div className="how-box">
        <div className="how-title">How multiple accounts work</div>
        <ul className="how-list">
          <li>
            ⭐ <strong>Primary</strong> — Default settlement destination for all transactions
          </li>
          <li>
            ➕ <strong>Additional accounts</strong> — Assign to specific currencies, methods or
            merchant accounts
          </li>
          <li>
            🔄 <strong>Switch primary</strong> — You can change the primary account anytime from
            your dashboard
          </li>
        </ul>
      </div>
    </>
  );
}

interface CardProps {
  index: number;
  account: BankDraft;
  errors: Errors;
  onChange: (patch: Partial<BankDraft>) => void;
  onPrimary: () => void;
  onRemove: () => void;
}

function BankCard({ index, account: a, errors, onChange, onPrimary, onRemove }: CardProps) {
  const [collapsed, setCollapsed] = useState(false);
  const bind = (
    key:
      | 'holderName'
      | 'bankName'
      | 'currency'
      | 'accountNumber'
      | 'swift'
      | 'branchCode'
      | 'iban'
      | 'label',
  ) => ({
    value: a[key] ?? '',
    error: errors[key],
    onChange: (e: { target: { value: string } }) => onChange({ [key]: e.target.value }),
  });

  return (
    <div className={`bank-account-card${a.primary ? ' is-primary' : ''}`}>
      <div className="bac-header">
        <div className="bac-head-main">
          <div className="bac-num">{index + 1}</div>
          <div>
            <div className="bac-title">{a.holderName || `Bank Account ${index + 1}`}</div>
            <div className="bac-sub">
              {a.primary ? 'Primary settlement account' : 'Additional account'}
            </div>
          </div>
        </div>
        <div className="bac-head-side">
          {a.primary && <span className="badge b-violet">⭐ Primary</span>}
          <button
            type="button"
            className="bac-collapse-btn"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand' : 'Collapse'}
          >
            {collapsed ? '▼' : '▲'}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="bac-body">
          {a.primary && (
            <div className="bac-primary-strip">
              <span aria-hidden>⭐</span>
              <span>
                This is your <strong>primary settlement account</strong>. All payments will be
                settled here by default.
              </span>
            </div>
          )}
          <div className="field-grid fg-2">
            <TextField
              className="full"
              label={<Req>Account Holder Name</Req>}
              placeholder="TechStore Pte Ltd"
              hint="Must exactly match your business registration name"
              maxLength={200}
              {...bind('holderName')}
            />
            <SelectField label={<Req>Bank Name</Req>} {...bind('bankName')}>
              <option value="">Select bank...</option>
              {Object.entries(SETTLEMENT_BANKS).map(([region, banks]) => (
                <optgroup key={region} label={region}>
                  {banks.map((b) => (
                    <option key={b}>{b}</option>
                  ))}
                </optgroup>
              ))}
            </SelectField>
            <SelectField label={<Req>Account Currency</Req>} {...bind('currency')}>
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </SelectField>
            <TextField
              label={<Req>Account Number</Req>}
              placeholder="0012345678"
              inputClassName="mono"
              autoComplete="off"
              maxLength={34}
              {...bind('accountNumber')}
            />
            <TextField
              label={<Req>SWIFT / BIC Code</Req>}
              placeholder="DBSSSGSG"
              inputClassName="mono upper"
              hint="8 or 11 characters — on your bank statement"
              maxLength={11}
              {...bind('swift')}
            />
            <TextField
              label={<Opt>Branch Code</Opt>}
              placeholder="e.g. 7171"
              inputClassName="mono"
              maxLength={20}
              {...bind('branchCode')}
            />
            <TextField
              label={<Opt note="(if applicable)">IBAN</Opt>}
              placeholder="—"
              inputClassName="mono"
              maxLength={40}
              {...bind('iban')}
            />
            <TextField
              className="full"
              label={<Opt>Purpose / Label</Opt>}
              placeholder="e.g. Main SGD collection, SG PayNow only..."
              maxLength={100}
              {...bind('label')}
            />
          </div>

          {!a.primary && (
            <div className="bac-actions">
              <Button variant="default" onClick={onPrimary}>
                ⭐ Set as Primary
              </Button>
              <Button variant="default" className="btn-danger-text" onClick={onRemove}>
                Remove account
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
