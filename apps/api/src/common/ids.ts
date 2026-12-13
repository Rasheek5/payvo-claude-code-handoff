import { randomBytes } from 'node:crypto';

/** Public, prefixed, unguessable ids for API objects: `pay_…`, `evt_…`, `cs_…`. 120 bits of randomness. */
export const publicId = (prefix: 'pay' | 'evt' | 'cs') => `${prefix}_${randomBytes(15).toString('base64url')}`;
