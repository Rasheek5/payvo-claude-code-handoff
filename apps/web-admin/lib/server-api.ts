import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { API_URL, SESSION_COOKIE } from './config';

/** GET from the Payvo API on the server, forwarding the admin session. 401 -> /login; other errors throw (error.tsx). */
export async function serverGet<T>(path: string): Promise<T> {
  const sid = (await cookies()).get(SESSION_COOKIE)?.value;
  const res = await fetch(`${API_URL}${path}`, {
    headers: sid ? { cookie: `${SESSION_COOKIE}=${sid}` } : {},
    cache: 'no-store',
  });
  if (res.status === 401) redirect('/login');
  if (!res.ok) throw new Error(`GET ${path} failed with ${res.status}`);
  return (await res.json()) as T;
}
