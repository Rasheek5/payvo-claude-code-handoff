/** A vendor's fee schedule row for one method: percent (e.g. "2.9000") + fixed minor units in `currency`. */
export interface FeeSchedule {
  percent: string;
  fixedMinor: bigint;
  currency: string;
}

/** What gets stored on the payment, once, when the vendor accepts it. */
export interface VendorFeeSnapshot {
  /** Total fee in the payment currency: percent part, plus the fixed part when it's in the same currency. */
  vendorFee: bigint;
  vendorFeeCurrency: string;
  /** Percent rate as charged, e.g. "2.9000". */
  vendorFeeRate: string;
  /** The fixed part in its own currency, kept separately so a cross-currency fixed fee is never lost. */
  vendorFeeFixed: bigint;
  vendorFeeFixedCurrency: string;
}

const RATE_DECIMALS = 4;
/** percent / 100 with 4 decimals: rate "2.9000" -> 29000 / 1_000_000. */
const RATE_DIVISOR = 100n * 10n ** BigInt(RATE_DECIMALS);

/** "2.9" / "2.9000" -> 29000n (exact; no floating point). */
function rateUnits(percent: string): bigint {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(percent);
  if (!m) throw new Error(`Invalid fee percent: ${percent}`);
  const frac = (m[2] ?? '').padEnd(RATE_DECIMALS, '0');
  if (frac.length > RATE_DECIMALS) throw new Error(`Fee percent has more than ${RATE_DECIMALS} decimals: ${percent}`);
  return BigInt(m[1]!) * 10n ** BigInt(RATE_DECIMALS) + BigInt(frac);
}

/** Rounds half up (amounts and rates are non-negative). */
const divRoundHalfUp = (n: bigint, d: bigint) => (n * 2n + d) / (2n * d);

/** Computes the fee snapshot for an amount in minor units. */
export function computeVendorFee(amount: bigint, currency: string, fee: FeeSchedule): VendorFeeSnapshot {
  const units = rateUnits(fee.percent);
  const percentPart = divRoundHalfUp(amount * units, RATE_DIVISOR);
  const fixedInPaymentCurrency = fee.currency === currency ? fee.fixedMinor : 0n;
  return {
    vendorFee: percentPart + fixedInPaymentCurrency,
    vendorFeeCurrency: currency,
    vendorFeeRate: (Number(units) / 10 ** RATE_DECIMALS).toFixed(RATE_DECIMALS),
    vendorFeeFixed: fee.fixedMinor,
    vendorFeeFixedCurrency: fee.currency,
  };
}
