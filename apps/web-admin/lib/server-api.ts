import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { request } from '@payvo/ui/http';
import { clientIpHeader } from '@payvo/ui/proxy';
import { API_URL, SESSION_COOKIE } from './config';

/** GET from the Payvo API on the server, forwarding the admin session. 401 -> /login; other errors throw (error.tsx). */
export async function serverGet<T>(path: string): Promise<T> {
  const sid = (await cookies()).get(SESSION_COOKIE)?.value;
  const res = await request<T>('GET', `${API_URL}${path}`, {
    headers: { ...(await clientIpHeader()), ...(sid ? { cookie: `${SESSION_COOKIE}=${sid}` } : {}) },
    cache: 'no-store',
  });
  if (res.ok) return res.data;
  if (res.status === 401) redirect('/login');
  throw new Error(`GET ${path} failed with ${res.status} (${res.error.code})`);
}
