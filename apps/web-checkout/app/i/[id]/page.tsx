import type { PublicInvoiceView } from '@payvo/schemas';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { InvoicePage } from '@/components/invoice/InvoicePage';
import { publicGet } from '@/lib/public-api';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Invoice', referrer: 'no-referrer' };

const INVOICE_ID = /^inv_[A-Za-z0-9_-]{20}$/;

async function loadInvoice(id: string): Promise<PublicInvoiceView> {
  if (!INVOICE_ID.test(id)) notFound();
  return publicGet<PublicInvoiceView>(`/billing/invoices/${id}`);
}

/** pay.payvo.io/i/<invoice id>: Payvo's invoice to a merchant, payable online or by bank transfer. */
export default async function Invoice({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <InvoicePage invoice={await loadInvoice(id)} />;
}
