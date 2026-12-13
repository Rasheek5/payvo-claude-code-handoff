'use client';
import { useState, type FormEvent } from 'react';
import {
  COUNTRY_FLAGS,
  COUNTRY_NAMES,
  SETUP_TOKEN_TTL_SECONDS,
  countrySchema,
  type Country,
  type MerchantInviteBody,
} from '@payvo/schemas';
import { Alert, Button, Modal, ModalBody, SelectField, TextField } from '@payvo/ui';
import { fieldErrors } from '@payvo/ui/auth';
import { useApiAction } from '@/lib/use-api-action';

const LINK_HOURS = SETUP_TOKEN_TTL_SECONDS.merchant / 3600;

/** Prototype "Invite Merchant" modal. The merchant chooses the plan in onboarding (step 5), so the prototype's Plan field is not here. */
export function InviteMerchantModal({
  onClose,
  onInvited,
}: {
  onClose: () => void;
  onInvited: (email: string) => void;
}) {
  const run = useApiAction();
  const [legalName, setLegalName] = useState('');
  const [email, setEmail] = useState('');
  const [country, setCountry] = useState<Country | ''>('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    const res = await run('POST', '/admin/merchants/invites', {
      legalName,
      email,
      country,
    } as MerchantInviteBody);
    setBusy(false);
    if (res.ok) return onInvited(email);
    if (res.error.code === 'VALIDATION_FAILED') setErrors(fieldErrors(res.error));
    else setFormError(res.error.message);
  }

  return (
    <Modal
      title="Invite Merchant"
      subtitle="They'll receive an email to complete their onboarding"
      onClose={onClose}
      dismissible={!busy}
    >
      <form onSubmit={(e) => void submit(e)} noValidate>
        <ModalBody>
          <TextField
            label="Business Name *"
            placeholder="e.g. TechStore Pte Ltd"
            maxLength={200}
            value={legalName}
            onChange={(e) => setLegalName(e.target.value)}
            error={errors.legalName}
          />
          <TextField
            label="Contact Email *"
            type="email"
            placeholder="billing@business.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={errors.email}
          />
          <SelectField
            label="Country *"
            value={country}
            onChange={(e) => setCountry(e.target.value as Country)}
            error={errors.country}
          >
            <option value="">Select country</option>
            {countrySchema.options.map((c) => (
              <option key={c} value={c}>
                {COUNTRY_FLAGS[c]} {COUNTRY_NAMES[c]}
              </option>
            ))}
          </SelectField>
          <div className="modal-note">
            📧 Payvo will send a secure onboarding link valid for{' '}
            <strong>{LINK_HOURS} hours</strong>. The merchant fills in all business details, uploads
            documents, and submits for your review.
          </div>
          {formError && <Alert tone="err">{formError}</Alert>}
        </ModalBody>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Send Invite →
          </Button>
        </div>
      </form>
    </Modal>
  );
}
