'use client';
import { useMemo, useState, type FormEvent } from 'react';
import {
  COUNTRY_FLAGS,
  COUNTRY_METHODS,
  COUNTRY_NAMES,
  PAYMENT_METHOD_INFO,
  PAYMENT_METHODS,
  VENDOR_ADAPTERS,
  VENDOR_ADAPTER_INFO,
  countrySchema,
  type Country,
  type PaymentMethod,
  type VendorAdapterId,
  type VendorDetail,
} from '@payvo/schemas';
import { Alert, Button, CheckboxGroup, Modal, ModalBody, SelectField, TextField } from '@payvo/ui';
import { fieldErrors } from '@payvo/ui/auth';
import { useApiAction } from '@/lib/use-api-action';

type Props =
  | { mode: 'create'; vendor?: undefined; onClose: () => void; onSaved: (id: string) => void }
  | { mode: 'edit'; vendor: VendorDetail; onClose: () => void; onSaved: (id: string) => void };

const slugify = (s: string) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);

/** Add / edit vendor. Slug and adapter are fixed once created (webhook URLs and credentials depend on them). */
export function VendorFormModal({ mode, vendor, onClose, onSaved }: Props) {
  const run = useApiAction();
  const [name, setName] = useState(vendor?.name ?? '');
  const [slug, setSlug] = useState(vendor?.slug ?? '');
  const [slugTouched, setSlugTouched] = useState(false);
  const [adapter, setAdapter] = useState<VendorAdapterId>(vendor?.adapter ?? 'stripe');
  const [countries, setCountries] = useState<Country[]>(vendor?.countries ?? []);
  const [methods, setMethods] = useState<PaymentMethod[]>(vendor?.methods ?? []);
  const [notes, setNotes] = useState(vendor?.notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Only offer methods that exist in a selected country; drop ones that no longer fit.
  const offered = useMemo(
    () => PAYMENT_METHODS.filter((m) => countries.some((c) => COUNTRY_METHODS[c].includes(m))),
    [countries],
  );
  const changeCountries = (next: Country[]) => {
    setCountries(next);
    setMethods((cur) => cur.filter((m) => next.some((c) => COUNTRY_METHODS[c].includes(m))));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    const body = { name, countries, methods, notes };
    const res =
      mode === 'create'
        ? await run<VendorDetail>('POST', '/admin/vendors', { ...body, slug, adapter })
        : await run<VendorDetail>('PATCH', `/admin/vendors/${vendor.id}`, body);
    setBusy(false);
    if (res.ok) {
      onSaved(res.data.id);
      onClose();
    } else if (res.error.issues?.length) {
      setErrors(fieldErrors(res.error));
    } else {
      setFormError(res.error.message);
    }
  }

  return (
    <Modal
      title={mode === 'create' ? 'Add vendor' : `Edit ${vendor.name}`}
      onClose={onClose}
      dismissible={!busy}
      wide
    >
      <form onSubmit={(e) => void submit(e)} noValidate>
        <ModalBody>
          <div className="field-row">
            <TextField
              label="Name"
              value={name}
              maxLength={80}
              onChange={(e) => {
                setName(e.target.value);
                if (mode === 'create' && !slugTouched) setSlug(slugify(e.target.value));
              }}
              error={errors.name}
            />
            <TextField
              label="Slug"
              value={slug}
              disabled={mode === 'edit'}
              hint={mode === 'edit' ? 'Fixed after creation' : 'Used in the webhook URL'}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value);
              }}
              error={errors.slug}
            />
          </div>
          <SelectField
            label="Adapter"
            value={adapter}
            disabled={mode === 'edit'}
            hint={`API base URL: ${VENDOR_ADAPTER_INFO[adapter].baseUrl}`}
            onChange={(e) => setAdapter(e.target.value as VendorAdapterId)}
            error={errors.adapter}
          >
            {VENDOR_ADAPTERS.map((a) => (
              <option key={a} value={a}>
                {VENDOR_ADAPTER_INFO[a].name}
              </option>
            ))}
          </SelectField>
          <CheckboxGroup
            legend="Countries"
            options={countrySchema.options.map((c) => ({
              value: c,
              label: `${COUNTRY_FLAGS[c]} ${COUNTRY_NAMES[c]}`,
            }))}
            value={countries}
            onChange={changeCountries}
            error={errors.countries}
          />
          <CheckboxGroup
            legend="Payment methods"
            options={offered.map((m) => ({
              value: m,
              label: PAYMENT_METHOD_INFO[m].label,
              hint: PAYMENT_METHOD_INFO[m].kind,
            }))}
            value={methods}
            onChange={setMethods}
            error={errors.methods}
          />
          {countries.length === 0 && (
            <p className="field-hint">Choose countries to see their payment methods.</p>
          )}
          <div className="field">
            <label htmlFor="vendor-notes">Notes</label>
            <textarea
              id="vendor-notes"
              rows={3}
              maxLength={2000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
          {formError && <Alert tone="err">{formError}</Alert>}
        </ModalBody>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            {mode === 'create' ? 'Create vendor' : 'Save changes'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
