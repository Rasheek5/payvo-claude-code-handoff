'use client';
import { useState, type FormEvent } from 'react';
import type {
  MerchantAccountList,
  MerchantAccountView,
  MerchantDetail,
  PayoutBankOption,
} from '@payvo/schemas';
import {
  Alert,
  Button,
  Card,
  Modal,
  ModalBody,
  SelectField,
  TextField,
  formatDate,
} from '@payvo/ui';
import { fieldErrors } from '@payvo/ui/auth';
import { VolumeCell } from '@/components/VolumeCell';
import { useApiAction } from '@/lib/use-api-action';

type Dialog = { kind: 'create' } | { kind: 'edit'; account: MerchantAccountView } | null;

const bankLabel = (b: PayoutBankOption) =>
  `${b.bankName} ••${b.last4} · ${b.currency}${b.primary ? ' · primary' : ''}`;

/**
 * Merchant sub-accounts (prototype merchant detail → Accounts). Each account has its own API keys
 * and payments, and is paid out separately, to its linked bank account when it has one.
 */
export function AccountsTab({
  merchant,
  list,
  editable,
  notify,
}: {
  merchant: MerchantDetail;
  list: MerchantAccountList;
  editable: boolean;
  notify: (msg: string) => void;
}) {
  const [dialog, setDialog] = useState<Dialog>(null);

  return (
    <>
      <Card
        title="Accounts"
        subtitle="Each account has its own API keys and payment requests, and is paid out separately."
        actions={
          editable && (
            <Button size="sm" onClick={() => setDialog({ kind: 'create' })}>
              + Create Account
            </Button>
          )
        }
      >
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Account</th>
                <th>Payout bank</th>
                <th>API keys</th>
                <th>Payments</th>
                <th>Volume</th>
                <th>Created</th>
                {editable && <th aria-label="Actions" />}
              </tr>
            </thead>
            <tbody>
              {list.data.map((a) => (
                <tr key={a.id}>
                  <td>
                    <div className="td-bold">
                      {a.name}
                      {a.isDefault && <span className="badge b-gray">Default</span>}
                    </div>
                    <span className="mpill mpill-gray">{a.id}</span>
                  </td>
                  <td>
                    {a.bank ? (
                      bankLabel(a.bank)
                    ) : (
                      <span className="td-sub">By currency (primary first)</span>
                    )}
                  </td>
                  <td>{a.keys.active} active</td>
                  <td className="mono">
                    {a.payments.live} live
                    <div className="td-sub">{a.payments.test} test</div>
                  </td>
                  <td>
                    <VolumeCell volume={a.volume} />
                  </td>
                  <td className="td-sub">{formatDate(a.createdAt)}</td>
                  {editable && (
                    <td className="td-actions">
                      <Button
                        size="sm"
                        variant="default"
                        aria-label={`Edit ${a.name}`}
                        onClick={() => setDialog({ kind: 'edit', account: a })}
                      >
                        Edit
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {dialog && (
        <AccountModal
          merchant={merchant}
          banks={list.bankAccounts}
          account={dialog.kind === 'edit' ? dialog.account : null}
          onClose={() => setDialog(null)}
          onSaved={(a) => {
            setDialog(null);
            notify(dialog.kind === 'edit' ? 'Account updated' : `${a.name} created`);
          }}
        />
      )}
    </>
  );
}

function AccountModal({
  merchant,
  banks,
  account,
  onClose,
  onSaved,
}: {
  merchant: MerchantDetail;
  banks: PayoutBankOption[];
  account: MerchantAccountView | null;
  onClose: () => void;
  onSaved: (a: MerchantAccountView) => void;
}) {
  const run = useApiAction();
  const [name, setName] = useState(account?.name ?? '');
  const [bankAccountId, setBankAccountId] = useState(account?.bank?.id ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    const body = { name, bankAccountId: bankAccountId || null };
    const res = account
      ? await run<MerchantAccountView>(
          'PATCH',
          `/admin/merchants/${merchant.id}/accounts/${account.id}`,
          body,
        )
      : await run<MerchantAccountView>('POST', `/admin/merchants/${merchant.id}/accounts`, body);
    setBusy(false);
    if (res.ok) return onSaved(res.data);
    const fields = fieldErrors(res.error);
    if (Object.keys(fields).length) setErrors(fields);
    else setFormError(res.error.message);
  }

  return (
    <Modal
      title={account ? 'Edit account' : 'Create account'}
      subtitle={merchant.legalName}
      onClose={onClose}
      dismissible={!busy}
    >
      <form onSubmit={(e) => void submit(e)} noValidate>
        <ModalBody>
          <TextField
            label="Account name"
            placeholder="e.g. Orchard Road store"
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={errors.name}
          />
          <SelectField
            label="Payout bank account"
            hint="Payouts for this account go here. Without one, Payvo picks the merchant's account in the payout currency (primary first)."
            value={bankAccountId}
            onChange={(e) => setBankAccountId(e.target.value)}
            error={errors.bankAccountId}
          >
            <option value="">By payout currency</option>
            {banks.map((b) => (
              <option key={b.id} value={b.id}>
                {bankLabel(b)}
              </option>
            ))}
          </SelectField>
          {banks.length === 0 && (
            <div className="modal-note">
              The merchant hasn&apos;t added bank accounts in onboarding yet.
            </div>
          )}
          {formError && <Alert tone="err">{formError}</Alert>}
        </ModalBody>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            {account ? 'Save account' : 'Create account'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
