'use client';
import type { RiskQueue, RiskQueueFilter } from '@payvo/schemas';
import { PaymentReviewsView } from '@payvo/ui/views';
import { PaymentModal } from '@/components/PaymentModal';

/** Confirmations → Payments for staff: the shared queue, with the full payment detail on Review. */
export function AdminPaymentReviews({ queue, filter, editable }: { queue: RiskQueue; filter: RiskQueueFilter; editable: boolean }) {
  return <PaymentReviewsView audience="admin" queue={queue} filter={filter} editable={editable} PaymentDetail={PaymentModal} />;
}
