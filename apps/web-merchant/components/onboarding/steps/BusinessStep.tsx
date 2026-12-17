'use client';
import {
  COUNTRY_FLAGS,
  COUNTRY_NAMES,
  ENTITY_TYPES,
  INDUSTRIES,
  PHONE_PREFIXES,
  countrySchema,
} from '@payvo/schemas';
import { SelectField, TextField } from '@payvo/ui';
import { Opt, Req } from '../labels';
import type { BusinessDraft, Errors } from '../model';

const PREFIXES = [...new Set(Object.values(PHONE_PREFIXES))];

/**
 * Onboarding step 1. With `reviewedOnly` (a Business Profile change request), it shows just the
 * fields Payvo reviews: contact details are edited directly on the profile, and the country is fixed.
 */
export function BusinessStep({
  draft,
  errors,
  onChange,
  reviewedOnly = false,
}: {
  draft: BusinessDraft;
  errors: Errors;
  onChange: (d: BusinessDraft) => void;
  reviewedOnly?: boolean;
}) {
  const bind = (key: keyof BusinessDraft) => ({
    value: (draft[key] as string | undefined) ?? '',
    error: errors[key],
    onChange: (e: { target: { value: string } }) => onChange({ ...draft, [key]: e.target.value }),
  });

  return (
    <>
      <section className="section">
        <h2 className="section-title">Company Information</h2>
        <div className="field-grid fg-2">
          <TextField
            className="full"
            label={<Req>Legal Business Name</Req>}
            placeholder="e.g. TechStore Pte Ltd"
            hint="Exactly as on your business registration certificate"
            maxLength={200}
            {...bind('legalName')}
          />
          <TextField
            label={<Opt note="(if different)">Trading / Brand Name</Opt>}
            placeholder="e.g. TechStore"
            maxLength={200}
            {...bind('tradingName')}
          />
          <TextField
            label={<Req>Registration Number</Req>}
            placeholder="e.g. 202300012Z"
            maxLength={50}
            {...bind('registrationNumber')}
          />
          <SelectField label={<Req>Business Entity Type</Req>} {...bind('entityType')}>
            <option value="">Select type...</option>
            {ENTITY_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </SelectField>
          <TextField
            type="date"
            label={<Req>Date of Incorporation</Req>}
            {...bind('incorporatedOn')}
          />
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">Business Category</h2>
        <div className="field-grid fg-2">
          <SelectField label={<Req>Industry</Req>} {...bind('industry')}>
            <option value="">Select industry...</option>
            {INDUSTRIES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </SelectField>
          <TextField
            label={<Req>Business Description</Req>}
            placeholder="e.g. Online electronics retailer"
            maxLength={1000}
            {...bind('description')}
          />
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">Registered Address</h2>
        <div className="field-grid fg-2">
          <TextField
            className="full"
            label={<Req>Street Address</Req>}
            placeholder="e.g. 10 Anson Road, #10-01"
            maxLength={200}
            {...bind('street')}
          />
          <TextField
            label={<Req>City</Req>}
            placeholder="Singapore"
            maxLength={100}
            {...bind('city')}
          />
          <TextField
            label={<Req>Postal Code</Req>}
            placeholder="079903"
            maxLength={20}
            {...bind('postalCode')}
          />
          <SelectField label={<Req>Country</Req>} disabled={reviewedOnly} {...bind('country')}>
            {countrySchema.options.map((c) => (
              <option key={c} value={c}>
                {COUNTRY_FLAGS[c]} {COUNTRY_NAMES[c]}
              </option>
            ))}
          </SelectField>
          <TextField
            label={<Opt>State / Province</Opt>}
            placeholder="—"
            maxLength={100}
            {...bind('state')}
          />
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">{reviewedOnly ? 'Website' : 'Contact Information'}</h2>
        <div className="field-grid fg-2">
          {!reviewedOnly && (
            <>
              <TextField
                type="email"
                label={<Req>Business Email</Req>}
                placeholder="hello@techstore.sg"
                {...bind('businessEmail')}
              />
              <div className="field">
                <label htmlFor="biz-phone">
                  <Req>Business Phone</Req>
                </label>
                <div className="phone-row">
                  <select
                    aria-label="Country code"
                    value={draft.phonePrefix ?? ''}
                    onChange={(e) => onChange({ ...draft, phonePrefix: e.target.value })}
                  >
                    {PREFIXES.map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                  <input
                    id="biz-phone"
                    type="tel"
                    placeholder="6123 4567"
                    className={errors.phone ? 'err' : undefined}
                    aria-invalid={errors.phone ? true : undefined}
                    value={draft.phone ?? ''}
                    onChange={(e) => onChange({ ...draft, phone: e.target.value })}
                  />
                </div>
                {errors.phone && (
                  <div className="field-err" role="alert">
                    {errors.phone}
                  </div>
                )}
              </div>
            </>
          )}
          <TextField
            type="url"
            label={<Req>Website URL</Req>}
            placeholder="https://techstore.sg"
            {...bind('website')}
          />
          {!reviewedOnly && (
            <TextField
              type="email"
              label={<Opt>Support Email</Opt>}
              placeholder="support@techstore.sg"
              {...bind('supportEmail')}
            />
          )}
        </div>
      </section>
    </>
  );
}
