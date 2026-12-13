'use client';
import { Button, EmptyState } from '@payvo/ui';

export default function PanelError({ reset }: { error: Error; reset: () => void }) {
  return (
    <EmptyState icon="!" title="Something went wrong">
      This page couldn't load.{' '}
      <Button variant="default" size="sm" onClick={reset}>
        Try again
      </Button>
    </EmptyState>
  );
}
