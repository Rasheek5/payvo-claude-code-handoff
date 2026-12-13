import { Notice } from '@/components/Notice';

export default function NotFound() {
  return (
    <Notice
      icon="⚠"
      title="Checkout not found"
      text="This payment link is not valid. Go back to the store and start the checkout again."
    />
  );
}
