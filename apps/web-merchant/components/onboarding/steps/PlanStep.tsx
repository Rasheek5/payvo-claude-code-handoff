'use client';
import {
  CUSTOM_ACCOUNT_COUNTS,
  CUSTOM_COUNTRIES,
  CUSTOM_PLAN_FEATURES,
  CUSTOM_SPECIAL_METHODS,
  CUSTOM_TRANSACTION_SIZES,
  CUSTOM_VOLUMES,
  PLANS,
  type PlanId,
  type PlanInfo,
} from '@payvo/schemas';
import { SelectField, TextAreaField } from '@payvo/ui';
import { InfoBox, Req } from '../labels';
import { nested, type Errors, type PlanDraft } from '../model';

const usd = (n: number) => `$${n.toLocaleString('en-US')}`;
const BADGE: Record<PlanInfo['id'], string> = {
  starter: 'b-violet',
  growth: 'plan-growth',
  business: 'b-amber',
};

export function planPriceLabel(plan: PlanDraft): string | null {
  const info = PLANS.find((p) => p.id === plan.planId);
  if (!info) return null;
  return plan.cycle === 'annual'
    ? `${usd(info.annual)}/year · billed annually`
    : `${usd(info.monthly)}/month · billed monthly`;
}

export function PlanStep({
  draft,
  errors,
  onChange,
}: {
  draft: PlanDraft;
  errors: Errors;
  onChange: (d: PlanDraft) => void;
}) {
  const annual = draft.cycle === 'annual';
  const select = (planId: PlanId) =>
    onChange({
      ...draft,
      planId,
      custom: planId === 'custom' ? (draft.custom ?? {}) : draft.custom,
    });
  const custom = draft.custom ?? {};
  const customErrors = nested(errors, 'custom');
  const setCustom = (patch: Partial<NonNullable<PlanDraft['custom']>>) =>
    onChange({ ...draft, custom: { ...custom, ...patch } });
  const selected = PLANS.find((p) => p.id === draft.planId);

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
        {annual && <span className="badge b-green">Save 17%</span>}
      </div>

      <div className="plan-grid" role="radiogroup" aria-label="Plan">
        {PLANS.map((p) => {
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
                <span className={`badge sm ${BADGE[p.id]}`}>{p.name}</span>
              </div>
              <div className="pc-price">
                <span className="pc-amount">{usd(annual ? p.annual : p.monthly)}</span>
                <span className="pc-period">{annual ? '/yr' : '/mo'}</span>
              </div>
              {annual && <div className="pc-annual-note">{usd(p.annual)}/yr — 2 months free</div>}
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
        aria-checked={draft.planId === 'custom'}
        className={`plan-card plan-card-custom${draft.planId === 'custom' ? ' selected' : ''}`}
        onClick={() => select('custom')}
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
          {draft.planId === 'custom' ? '✓ Custom Plan requested' : 'Request Custom Plan'}
        </span>
      </button>

      {draft.planId === 'custom' && (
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
            <div className="ps-price">{planPriceLabel(draft)}</div>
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
