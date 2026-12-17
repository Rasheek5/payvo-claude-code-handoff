import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { request } from '@payvo/ui/http';
import { clientIpHeader } from '@payvo/ui/proxy';
import { can, type AdminModule, type AdminRole } from '@payvo/schemas';
import { API_URL, SESSION_COOKIE } from './config';

export const HOST = process.env.APP_HOST ?? 'admin.payvo.io';

export interface Me {
  user: { id: string; email: string; fullName: string | null; status: string; role: AdminRole };
  permissions: Record<AdminModule, 'none' | 'view' | 'edit'>;
}

/** The signed-in admin, or null. Cached per request so layout and page share one API call. */
export const getSession = cache(async (): Promise<Me | null> => {
  const sid = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!sid) return null;
  const res = await request<Me>('GET', `${API_URL}/auth/admin/me`, {
    headers: { ...(await clientIpHeader()), cookie: `${SESSION_COOKIE}=${sid}` },
    cache: 'no-store',
  });
  return res.ok ? res.data : null;
});

export async function requireSession(): Promise<Me> {
  const me = await getSession();
  if (!me) redirect('/login');
  return me;
}

export const canView = (me: Me, module: AdminModule) => can(me.user.role, module, 'view');
export const canEdit = (me: Me, module: AdminModule) => can(me.user.role, module, 'edit');
