import type { PublicMandateView } from '@payvo/schemas';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { MandatePage } from '@/components/mandate/MandatePage';
import { publicGet } from '@/lib/public-api';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Set up a direct debit', referrer: 'no-referrer' };

const MANDATE_ID = /^mdt_[A-Za-z0-9_-]{20}$/;

async function loadMandate(id: string): Promise<PublicMandateView> {
  if (!MANDATE_ID.test(id)) notFound();
  return publicGet<PublicMandateView>(`/mandates/${id}`);
}

/** pay.payvo.io/m/<mandate id>: the customer authorises an eGIRO / NACH direct debit mandate. */
export default async function Mandate({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MandatePage initial={await loadMandate(id)} />;
}
