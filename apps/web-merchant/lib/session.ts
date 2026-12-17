import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { request } from '@payvo/ui/http';
import { clientIpHeader } from '@payvo/ui/proxy';
import { canMerchant, type MerchantBilling, type MerchantContext, type MerchantModule, type MerchantPermissions, type OnboardingView, type RetentionPolicy } from '@payvo/schemas';

const API_URL = process.env.API_URL ?? 'http://localhost:4000';
export const HOST = process.env.APP_HOST ?? 'merchant.payvo.io';
const COOKIE = 'payvo_merchant_sid';

export interface Me {
  user: { id: string; email: string; fullName: string | null; status: string; merchantId: string };
  role: { id: string; name: string; isOwner: boolean };
  permissions: MerchantPermissions;
  merchant: MerchantContext;
}

/** Server-side GET to the Payvo API with the visitor's session cookie; null when signed out. */
async function apiGet<T>(path: string): Promise<T | null> {
  const sid = (await cookies()).get(COOKIE)?.value;
  if (!sid) return null;
  const res = await request<T>('GET', `${API_URL}${path}`, {
    headers: { ...(await clientIpHeader()), cookie: `${COOKIE}=${sid}` },
    cache: 'no-store',
  });
  if (res.ok) return res.data;
  if (res.status === 401) return null;
  throw new Error(`GET ${path} failed with ${res.status} (${res.error.code})`);
}

/** Panel data: GET /merchant/... for the signed-in user. Signed out -> /login; other errors throw (error.tsx). */
export async function panelGet<T>(path: string): Promise<T> {
  const data = await apiGet<T>(path);
  if (data === null) redirect('/login');
  return data;
}

/** Server-side session check: GET /auth/merchant/me. Cached per request so layout and page share one call. */
export const getSession = cache(() => apiGet<Me>('/auth/merchant/me'));

/** The panel is for approved merchants; everyone else is sent to onboarding or their application status. */
export async function requirePanelSession(): Promise<Me> {
  const me = await getSession();
  if (!me) redirect('/login');
  if (me.merchant.status !== 'APPROVED') redirect('/application');
  return me;
}

export const canView = (me: Me, module: MerchantModule) => canMerchant(me.permissions, module, 'view');
export const canEdit = (me: Me, module: MerchantModule) => canMerchant(me.permissions, module, 'edit');

/** The signed-in merchant's onboarding application. */
export const getOnboarding = () => apiGet<OnboardingView>('/merchant/onboarding');

/** The signed-in merchant's plan and invoices (after approval). */
export const getBilling = () => apiGet<MerchantBilling>('/merchant/billing');
export const getRetention = () => apiGet<RetentionPolicy>('/merchant/privacy/retention');
