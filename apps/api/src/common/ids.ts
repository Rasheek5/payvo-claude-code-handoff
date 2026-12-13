import { randomBytes } from 'node:crypto';

/**
 * Public, prefixed, unguessable ids for API objects: `pay_…`, `evt_…`, `cs_…`, `inv_…`, `re_…`
 * (refund), `stl_…` (settlement), `mdt_…` (mandate), `rr_…` (risk rule). 120 bits of randomness.
 */
export const publicId = (prefix: 'pay' | 'evt' | 'cs' | 'inv' | 're' | 'stl' | 'mdt' | 'rr') => `${prefix}_${randomBytes(15).toString('base64url')}`;
