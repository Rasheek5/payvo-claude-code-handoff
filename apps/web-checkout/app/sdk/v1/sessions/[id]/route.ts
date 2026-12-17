import { CHECKOUT_SESSION_ID_PATTERN, type CheckoutSdkResult } from '@payvo/schemas';
import { request } from '@payvo/ui/http';
import { clientIpHeader } from '@payvo/ui/proxy';
import { API_URL } from '@/lib/config';

/**
 * The outcome of a checkout, for Payvo's client SDKs (packages/schemas/src/checkout-sdk.ts).
 * Readable from any origin, as the web SDK runs on the merchant's site. Safe because it takes no
 * cookies or credentials and returns only what the session id's holder can already see.
 */
const HEADERS = {
  'access-control-allow-origin': '*',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!CHECKOUT_SESSION_ID_PATTERN.test(id)) {
    return Response.json({ code: 'NOT_FOUND', message: 'Checkout session not found' }, { status: 404, headers: HEADERS });
  }
  const res = await request<CheckoutSdkResult>('GET', `${API_URL}/checkout/sessions/${id}/result`, {
    headers: await clientIpHeader(),
    cache: 'no-store',
  });
  if (res.ok) return Response.json(res.data, { headers: HEADERS });
  const status = res.status >= 400 && res.status < 500 ? res.status : 502;
  return Response.json({ code: res.error.code, message: res.error.message }, { status, headers: HEADERS });
}
