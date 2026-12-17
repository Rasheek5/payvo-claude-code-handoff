import { randomBytes } from 'node:crypto';

/**
 * Public, prefixed, unguessable ids for API objects: `pay_…`, `evt_…`, `cs_…`, `inv_…`, `re_…`
 * (refund), `stl_…` (settlement), `mdt_…` (mandate), `rr_…` (risk rule), `acc_…` (merchant account), `pop_…` (payout provider), `mrl_…` (merchant role), `pc_…` (profile change).
 * 120 bits of randomness.
 */
export const publicId = (prefix: 'pay' | 'evt' | 'cs' | 'inv' | 're' | 'stl' | 'mdt' | 'rr' | 'acc' | 'pop' | 'mrl' | 'pc') => `${prefix}_${randomBytes(15).toString('base64url')}`;
