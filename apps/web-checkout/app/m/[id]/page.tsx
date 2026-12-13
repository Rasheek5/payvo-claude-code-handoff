import type { PublicMandateView } from '@payvo/schemas';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { MandatePage } from '@/components/mandate/MandatePage';
import { API_URL } from '@/lib/config';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Set up a direct debit', referrer: 'no-referrer' };

const MANDATE_ID = /^mdt_[A-Za-z0-9_-]{20}$/;

async function loadMandate(id: string): Promise<PublicMandateView> {
  if (!MANDATE_ID.test(id)) notFound();
  const res = await fetch(`${API_URL}/mandates/${id}`, { cache: 'no-store' });
  if (res.status === 404) notFound();
  if (!res.ok) throw new Error(`Mandate lookup failed with ${res.status}`);
  return (await res.json()) as PublicMandateView;
}

/** pay.payvo.io/m/<mandate id>: the customer authorises an eGIRO / NACH direct debit mandate. */
export default async function Mandate({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MandatePage initial={await loadMandate(id)} />;
}
