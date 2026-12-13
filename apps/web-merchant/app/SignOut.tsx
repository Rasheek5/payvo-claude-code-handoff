'use client';
import { useState } from 'react';
import { Button } from '@payvo/ui';
import { api } from '@payvo/ui/auth';

export function SignOut() {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="default"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        await api('POST', '/auth/merchant/logout');
        window.location.assign('/login');
      }}
    >
      Sign out
    </Button>
  );
}
