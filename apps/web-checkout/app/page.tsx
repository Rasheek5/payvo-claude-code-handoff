import { Notice } from '@/components/Notice';

/** pay.payvo.io itself has nothing to show: customers arrive on /c/<session id>. */
export default function Home() {
  return (
    <Notice
      icon="🔒"
      title="Payvo Checkout"
      text="Open the payment link from the store you are buying from."
    />
  );
}
