import type { PublicCheckoutView } from '@payvo/schemas';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Checkout } from '@/components/Checkout';
import { API_URL } from '@/lib/config';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Checkout', referrer: 'no-referrer' };

const SESSION_ID = /^cs_[A-Za-z0-9_-]{20}$/;
const PAYMENT_ID = /^pay_[A-Za-z0-9_-]{20}$/;

async function loadSession(id: string): Promise<PublicCheckoutView> {
  if (!SESSION_ID.test(id)) notFound();
  const res = await fetch(`${API_URL}/checkout/sessions/${id}`, { cache: 'no-store' });
  if (res.status === 404) notFound();
  if (!res.ok) throw new Error(`Checkout session lookup failed with ${res.status}`);
  return (await res.json()) as PublicCheckoutView;
}

/** pay.payvo.io/c/<session id>. `?payment=` marks a return from a bank or vendor page. */
export default async function CheckoutPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ payment?: string | string[] }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const session = await loadSession(id);
  const returned =
    typeof query.payment === 'string' && PAYMENT_ID.test(query.payment) ? query.payment : null;
  return <Checkout initial={session} returnedPaymentId={returned} />;
}
