import 'server-only';
import { cookies } from 'next/headers';
import type { MerchantBilling, OnboardingView } from '@payvo/schemas';

const API_URL = process.env.API_URL ?? 'http://localhost:4000';
export const HOST = process.env.APP_HOST ?? 'merchant.payvo.io';
const COOKIE = 'payvo_merchant_sid';

export interface Me {
  user: {
    id: string;
    email: string;
    fullName: string | null;
    status: string;
    role?: string;
    merchantId?: string;
  };
  permissions?: Record<string, 'none' | 'view' | 'edit'>;
}

/** Server-side GET to the Payvo API with the visitor's session cookie; null when signed out. */
async function apiGet<T>(path: string): Promise<T | null> {
  const sid = (await cookies()).get(COOKIE)?.value;
  if (!sid) return null;
  const res = await fetch(`${API_URL}${path}`, {
    headers: { cookie: `${COOKIE}=${sid}` },
    cache: 'no-store',
  });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`GET ${path} failed: ${res.status}`);
  return (await res.json()) as T;
}

/** Server-side session check: GET /auth/merchant/me. */
export const getSession = () => apiGet<Me>('/auth/merchant/me');

/** The signed-in merchant's onboarding application. */
export const getOnboarding = () => apiGet<OnboardingView>('/merchant/onboarding');

/** The signed-in merchant's plan and invoices (after approval). */
export const getBilling = () => apiGet<MerchantBilling>('/merchant/billing');
