import type { AuthoriseMandateResult, PublicMandateView } from '@payvo/schemas';
import { api } from '@payvo/ui/auth';

/** The hosted mandate page's calls (same-origin /api proxy). The mandate id is the only credential. */
const base = (id: string) => `/mandates/${encodeURIComponent(id)}`;

export const mandateApi = {
  authorise: (id: string, bank: string) =>
    api<AuthoriseMandateResult>('POST', `${base(id)}/authorise`, { bank }),
  sync: (id: string) => api<PublicMandateView>('POST', `${base(id)}/sync`),
  simulate: (id: string, outcome: 'approve' | 'decline') =>
    api<PublicMandateView>('POST', `${base(id)}/simulate`, { outcome }),
};
