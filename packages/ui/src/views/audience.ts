/**
 * Which panel a shared view renders in. Admin views cover every merchant; the merchant app
 * shows one merchant's own data, from the same API under /merchant instead of /admin.
 */
export type Audience = 'admin' | 'merchant';

/** API path of a panel route: `apiPath('merchant', '/refunds')` -> '/merchant/refunds'. */
export const apiPath = (audience: Audience, path: string) => `/${audience}${path}`;
