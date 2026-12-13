import Link from 'next/link';
import { EmptyState } from '@payvo/ui';

export default function NotFound() {
  return (
    <EmptyState icon="?" title="Page not found">
      <Link href="/" className="txt-link">
        Back to dashboard
      </Link>
    </EmptyState>
  );
}
