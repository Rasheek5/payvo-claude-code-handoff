'use client';
import { useState, type FormEvent } from 'react';
import { PHONE_PREFIXES, type BusinessDetails } from '@payvo/schemas';
import { Button, Card, SelectField, TextField, Toast, useToast } from '@payvo/ui';
import { fieldErrors } from '@payvo/ui/auth';
import { useApiAction } from '@payvo/ui/views';

const PREFIXES = [...new Set(Object.values(PHONE_PREFIXES))];
type Contact = { tradingName: string; businessEmail: string; phonePrefix: string; phone: string; supportEmail: string };

/** Contact details: saved at once, no review (they don't change who Payvo pays). */
export function ContactCard({ business, editable }: { business: Partial<BusinessDetails>; editable: boolean }) {
  const run = useApiAction();
  const [form, setForm] = useState<Contact>({
    tradingName: business.tradingName ?? '',
    businessEmail: business.businessEmail ?? '',
    phonePrefix: business.phonePrefix ?? PREFIXES[0]!,
    phone: business.phone ?? '',
    supportEmail: business.supportEmail ?? '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [toast, showToast] = useToast();
  const bind = (key: keyof Contact) => ({
    value: form[key],
    error: errors[key],
    disabled: !editable,
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
  });

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    // Blank optional fields are left out, so they clear.
    const body = Object.fromEntries(Object.entries(form).filter(([, v]) => v.trim() !== ''));
    const res = await run('PUT', '/merchant/profile/contact', body);
    setBusy(false);
    setErrors(res.ok ? {} : fieldErrors(res.error));
    showToast(res.ok ? 'Contact details saved' : res.error.message);
  }

  return (
    <Card title="Contact details" subtitle="How customers and Payvo reach you. Changes apply at once.">
      <form className="card-body" onSubmit={save} noValidate>
        <div className="field-row">
          <TextField label="Trading / brand name" placeholder="Optional" maxLength={200} {...bind('tradingName')} />
          <TextField type="email" label="Business email" {...bind('businessEmail')} />
        </div>
        <div className="field-row field-row-phone">
          <SelectField label="Phone code" {...bind('phonePrefix')}>
            {PREFIXES.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </SelectField>
          <TextField type="tel" label="Business phone" {...bind('phone')} />
          <TextField type="email" label="Support email" placeholder="Optional" {...bind('supportEmail')} />
        </div>
        {editable && (
          <div className="form-end">
            <Button type="submit" loading={busy}>
              Save contact details
            </Button>
          </div>
        )}
      </form>
      <Toast message={toast} />
    </Card>
  );
}
