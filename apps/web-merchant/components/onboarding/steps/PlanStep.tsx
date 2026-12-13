'use client';
import {
  CUSTOM_ACCOUNT_COUNTS,
  CUSTOM_COUNTRIES,
  CUSTOM_PLAN_FEATURES,
  CUSTOM_SPECIAL_METHODS,
  CUSTOM_TRANSACTION_SIZES,
  CUSTOM_PLAN_CHOICE,
  CUSTOM_VOLUMES,
  formatPrice,
  freeMonths,
  priceAmount,
  type PlanOffer,
} from '@payvo/schemas';
import { SelectField, TextAreaField } from '@payvo/ui';
import { InfoBox, Req } from '../labels';
import { nested, type Errors, type PlanDraft } from '../model';

/** Badge colours in plan order, as in the prototype (Starter, Growth, Business). */
const BADGES = ['b-violet', 'plan-growth', 'b-amber'];

export function planPriceLabel(plan: PlanDraft, plans: PlanOffer[]): string | null {
  const offer = plans.find((p) => p.id === plan.planId);
  if (!offer) return null;
  return plan.cycle === 'annual'
    ? `${formatPrice(offer.annual, offer.currency)}/year · billed annually`
    : `${formatPrice(offer.monthly, offer.currency)}/month · billed monthly`;
}

export function PlanStep({
  draft,
  plans,
  errors,
  onChange,
}: {
  draft: PlanDraft;
  /** Plans offered to this merchant, in their local currency. */
  plans: PlanOffer[];
  errors: Errors;
  onChange: (d: PlanDraft) => void;
}) {
  const annual = draft.cycle === 'annual';
  const saving = plans[0] ? freeMonths(plans[0]) : 0;
  const select = (planId: string) =>
    onChange({
      ...draft,
      planId,
      custom: planId === CUSTOM_PLAN_CHOICE ? (draft.custom ?? {}) : draft.custom,
    });
  const custom = draft.custom ?? {};
  const customErrors = nested(errors, 'custom');
  const setCustom = (patch: Partial<NonNullable<PlanDraft['custom']>>) =>
    onChange({ ...draft, custom: { ...custom, ...patch } });
  const selected = plans.find((p) => p.id === draft.planId);

  return (
    <>
      <InfoBox tone="green" icon="🎉">
        <strong>No credit card required now.</strong> Your chosen plan activates only after our
        compliance team approves your account. You will be invoiced on your first billing date.
      </InfoBox>

      <div className="cycle-row">
        <span className={`cycle-lbl${annual ? '' : ' on'}`}>Monthly</span>
        <button
          type="button"
          role="switch"
          aria-checked={annual}
          aria-label="Bill annually"
          className={`cycle-toggle${annual ? ' on' : ''}`}
          onClick={() => onChange({ ...draft, cycle: annual ? 'monthly' : 'annual' })}
        >
          <span className="cycle-knob" />
        </button>
        <span className={`cycle-lbl annual${annual ? ' on' : ''}`}>Annual</span>
        {annual && saving > 0 && (
          <span className="badge b-green">Save {Math.round((saving / 12) * 100)}%</span>
        )}
      </div>

      <div className="plan-grid" role="radiogroup" aria-label="Plan">
        {plans.map((p, i) => {
          const isSel = draft.planId === p.id;
          return (
            <button
              type="button"
              role="radio"
              aria-checked={isSel}
              key={p.id}
              className={['plan-card', p.popular && 'plan-card-featured', isSel && 'selected']
                .filter(Boolean)
                .join(' ')}
              onClick={() => select(p.id)}
            >
              {p.popular && <span className="pc-recommended">Most Popular</span>}
              <div className="pc-top">
                <span className={`badge sm ${BADGES[i] ?? BADGES[0]}`}>{p.name}</span>
              </div>
              <div className="pc-price">
                <span className="pc-cur">{p.currency}</span>
                <span className="pc-amount">
                  {priceAmount(annual ? p.annual : p.monthly, p.currency)}
                </span>
                <span className="pc-period">{annual ? '/yr' : '/mo'}</span>
              </div>
              {annual && freeMonths(p) > 0 && (
                <div className="pc-annual-note">
                  {formatPrice(p.annual, p.currency)}/yr — {freeMonths(p)} months free
                </div>
              )}
              <ul className="pc-features">
                {p.features.map((f) => (
                  <li key={f.text} className={`pc-feat${f.included ? '' : ' pc-no'}`}>
                    {f.included ? '✓' : '✕'} {f.text}
                  </li>
                ))}
              </ul>
              <span className="pc-select-btn">
                {isSel ? `✓ ${p.name} selected` : `Select ${p.name}`}
              </span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        role="radio"
        aria-checked={draft.planId === CUSTOM_PLAN_CHOICE}
        className={`plan-card plan-card-custom${draft.planId === CUSTOM_PLAN_CHOICE ? ' selected' : ''}`}
        onClick={() => select(CUSTOM_PLAN_CHOICE)}
      >
        <div className="pc-top split">
          <span className="badge sm plan-custom">Custom</span>
          <span className="pc-tailored">Tailored for you</span>
        </div>
        <div className="pc-price">
          <span className="pc-amount talk">Let&apos;s talk</span>
        </div>
        <ul className="pc-features">
          {CUSTOM_PLAN_FEATURES.map((f) => (
            <li key={f} className="pc-feat">
              ✓ {f}
            </li>
          ))}
        </ul>
        <span className="pc-select-btn">
          {draft.planId === CUSTOM_PLAN_CHOICE ? '✓ Custom Plan requested' : 'Request Custom Plan'}
        </span>
      </button>

      {draft.planId === CUSTOM_PLAN_CHOICE && (
        <div className="custom-form">
          <div className="custom-form-head">
            <span aria-hidden>✏️</span>
            <div>
              <div className="custom-form-title">Tell us about your requirements</div>
              <div className="custom-form-sub">
                Our team will review and come back with a tailored plan within 1 business day
              </div>
            </div>
          </div>
          <div className="custom-form-body">
            {errors.custom && (
              <InfoBox tone="red" icon="⚠">
                {errors.custom}
              </InfoBox>
            )}
            <div className="field-grid fg-2">
              <SelectField
                label={<Req>Expected Monthly Volume</Req>}
                value={custom.monthlyVolume ?? ''}
                error={customErrors.monthlyVolume}
                onChange={(e) => setCustom({ monthlyVolume: e.target.value })}
              >
                <option value="">Select range...</option>
                {CUSTOM_VOLUMES.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </SelectField>
              <SelectField
                label={<Req>Average Transaction Size</Req>}
                value={custom.averageTransaction ?? ''}
                error={customErrors.averageTransaction}
                onChange={(e) => setCustom({ averageTransaction: e.target.value })}
              >
                <option value="">Select range...</option>
                {CUSTOM_TRANSACTION_SIZES.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </SelectField>
              <SelectField
                label={<Req>Countries Needed</Req>}
                value={custom.countries ?? ''}
                error={customErrors.countries}
                onChange={(e) => setCustom({ countries: e.target.value })}
              >
                <option value="">Select...</option>
                {CUSTOM_COUNTRIES.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </SelectField>
              <SelectField
                label="Number of Merchant Accounts"
                value={custom.accounts ?? ''}
                onChange={(e) => setCustom({ accounts: e.target.value })}
              >
                <option value="">Select...</option>
                {CUSTOM_ACCOUNT_COUNTS.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </SelectField>
            </div>
            <div className="field">
              <span className="field-label">Special Payment Methods Required</span>
              <div className="chip-checks">
                {CUSTOM_SPECIAL_METHODS.map((m) => {
                  const on = custom.specialMethods?.includes(m) ?? false;
                  return (
                    <label key={m} className="chip-check">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() =>
                          setCustom({
                            specialMethods: on
                              ? custom.specialMethods?.filter((x) => x !== m)
                              : [...(custom.specialMethods ?? []), m],
                          })
                        }
                      />
                      {m}
                    </label>
                  );
                })}
              </div>
            </div>
            <TextAreaField
              label="Describe Your Requirements"
              rows={4}
              maxLength={2000}
              placeholder="Tell us about your business, expected payment volumes, countries you operate in, any specific integrations or compliance requirements, SLA expectations, or anything else that would help us build the right plan for you..."
              hint="The more detail you give, the faster we can get back with a tailored quote"
              value={custom.notes ?? ''}
              onChange={(e) => setCustom({ notes: e.target.value })}
            />
            <InfoBox tone="amber" icon="⏱">
              We will review your requirements and send a <strong>custom plan proposal</strong> to
              your business email within <strong>1 business day</strong>. You can still submit your
              application — we will finalise the plan before your account goes live.
            </InfoBox>
          </div>
        </div>
      )}

      {selected && (
        <div className="plan-summary">
          <div>
            <div className="ps-kicker">Selected Plan</div>
            <div className="ps-name">{selected.name} Plan</div>
            <div className="ps-price">{planPriceLabel(draft, plans)}</div>
          </div>
          <div className="ps-right">
            <div className="ps-kicker">Billing starts</div>
            <div className="ps-when">After account approval</div>
            <div className="ps-note">No charge today</div>
          </div>
        </div>
      )}

      <div className="sales-cta">
        <div>
          <div className="cta-title">Need something different?</div>
          <div className="cta-sub">
            Talk to our team about volume discounts, custom methods, or multi-country enterprise
            setups.
          </div>
        </div>
        <a className="btn btn-default" href="mailto:sales@payvo.io">
          Contact Sales
        </a>
      </div>
    </>
  );
}
