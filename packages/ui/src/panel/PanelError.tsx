'use client';
import { Button } from '../components/Button';
import { EmptyState } from '../components/Page';

/** A panel page that failed to load (the route group's error.tsx). */
export function PanelError({ reset }: { error: Error; reset: () => void }) {
  return (
    <EmptyState icon="!" title="Something went wrong">
      This page couldn&apos;t load.{' '}
      <Button variant="default" size="sm" onClick={reset}>
        Try again
      </Button>
    </EmptyState>
  );
}
