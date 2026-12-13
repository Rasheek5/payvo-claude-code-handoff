import 'server-only';
import { cookies } from 'next/headers';

const API_URL = process.env.API_URL ?? 'http://localhost:4000';
export const HOST = process.env.APP_HOST ?? 'merchant.payvo.io';
const COOKIE = 'payvo_merchant_sid';

export interface Me {
  user: { id: string; email: string; fullName: string | null; status: string; role?: string; merchantId?: string };
  permissions?: Record<string, 'none' | 'view' | 'edit'>;
}

/** Server-side session check: forwards the session cookie to GET /auth/merchant/me. */
export async function getSession(): Promise<Me | null> {
  const sid = (await cookies()).get(COOKIE)?.value;
  if (!sid) return null;
  const res = await fetch(`${API_URL}/auth/merchant/me`, { headers: { cookie: `${COOKIE}=${sid}` }, cache: 'no-store' });
  return res.ok ? ((await res.json()) as Me) : null;
}
