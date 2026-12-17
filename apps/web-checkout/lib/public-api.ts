import 'server-only';
import { notFound } from 'next/navigation';
import { request } from '@payvo/ui/http';
import { clientIpHeader } from '@payvo/ui/proxy';
import { API_URL } from './config';

/** GET a public object (checkout session, invoice, mandate) on the server; 404 -> not-found page. */
export async function publicGet<T>(path: string): Promise<T> {
  const res = await request<T>('GET', `${API_URL}${path}`, { headers: await clientIpHeader(), cache: 'no-store' });
  if (res.ok) return res.data;
  if (res.status === 404) notFound();
  throw new Error(`GET ${path} failed with ${res.status} (${res.error.code})`);
}
