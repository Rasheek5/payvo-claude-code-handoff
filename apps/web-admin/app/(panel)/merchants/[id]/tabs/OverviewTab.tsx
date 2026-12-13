import {
  COUNTRY_CURRENCY,
  COUNTRY_FLAGS,
  COUNTRY_NAMES,
  type MerchantDetail,
} from '@payvo/schemas';
import { Card, formatDate } from '@payvo/ui';
import { MERCHANT_STATUS } from '@/lib/payments-format';

export function OverviewTab({ merchant: m }: { merchant: MerchantDetail }) {
  const rate = m.stats.payments
    ? `${((m.stats.succeeded / m.stats.payments) * 100).toFixed(1)}%`
    : '—';
  return (
    <>
      <div className="g4">
        <div className="sc">
          <div className="sc-label">Payments</div>
          <div className="sc-val violet">{m.stats.payments}</div>
        </div>
        <div className="sc">
          <div className="sc-label">Live</div>
          <div className="sc-val">{m.stats.live}</div>
        </div>
        <div className="sc">
          <div className="sc-label">Test</div>
          <div className="sc-val">{m.stats.test}</div>
        </div>
        <div className="sc">
          <div className="sc-label">Success Rate</div>
          <div className="sc-val green">{rate}</div>
        </div>
      </div>
      <Card title="Business details">
        <dl className="kv card-body">
          <dt>Business name</dt>
          <dd>{m.legalName}</dd>
          <dt>Merchant ID</dt>
          <dd className="mono violet">{m.id}</dd>
          <dt>Country</dt>
          <dd>
            {COUNTRY_FLAGS[m.country]} {COUNTRY_NAMES[m.country]}
          </dd>
          <dt>Currency</dt>
          <dd>{COUNTRY_CURRENCY[m.country]}</dd>
          <dt>Owner</dt>
          <dd>{m.owner ? `${m.owner.name ?? '—'} · ${m.owner.email}` : '—'}</dd>
          <dt>Onboarding</dt>
          <dd>{MERCHANT_STATUS[m.status].label}</dd>
          <dt>Expected volume</dt>
          <dd>{m.expectedMonthlyVolume ?? '—'}</dd>
          <dt>Invited</dt>
          <dd>{formatDate(m.createdAt)}</dd>
        </dl>
      </Card>
    </>
  );
}
