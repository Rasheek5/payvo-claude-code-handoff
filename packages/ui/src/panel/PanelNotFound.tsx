import Link from 'next/link';
import { EmptyState } from '../components/Page';

/** Unknown panel path (the route group's not-found.tsx). */
export function PanelNotFound() {
  return (
    <EmptyState icon="?" title="Page not found">
      <Link href="/" className="txt-link">
        Back to dashboard
      </Link>
    </EmptyState>
  );
}
