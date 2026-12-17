'use client';
import { useRef, useState } from 'react';
import { LOGO_CONTENT_TYPES, LOGO_MAX_BYTES } from '@payvo/schemas';
import { Button, Card, Toast, useToast } from '@payvo/ui';
import { useApiAction } from '@payvo/ui/views';

/** Business logo: applies at once and shows on hosted checkout. PNG or JPG, at most 200 KB. */
export function LogoCard({ logoUrl, name, editable }: { logoUrl: string | null; name: string; editable: boolean }) {
  const run = useApiAction();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [toast, showToast] = useToast();

  async function upload(file: File | undefined) {
    if (!file) return;
    if (file.size > LOGO_MAX_BYTES) return showToast('The logo must be 200 KB or smaller');
    setBusy(true);
    const res = await run('POST', '/merchant/profile/logo', file);
    setBusy(false);
    if (input.current) input.current.value = '';
    showToast(res.ok ? 'Logo updated' : res.error.message);
  }

  async function remove() {
    const res = await run('DELETE', '/merchant/profile/logo');
    showToast(res.ok ? 'Logo removed' : res.error.message);
  }

  return (
    <Card title="Logo" subtitle="Customers see it on Payvo's hosted checkout. PNG or JPG, square works best, up to 200 KB.">
      <div className="card-body logo-row">
        <div className="logo-preview">
          {/* eslint-disable-next-line @next/next/no-img-element -- served by the API proxy, not next/image */}
          {logoUrl ? <img src={logoUrl} alt={`${name} logo`} /> : <span aria-hidden>No logo</span>}
        </div>
        {editable && (
          <>
            <input
              ref={input}
              type="file"
              accept={LOGO_CONTENT_TYPES.join(',')}
              className="sr-only"
              id="logo-file"
              aria-label="Logo file"
              onChange={(e) => upload(e.target.files?.[0])}
            />
            <Button variant="default" loading={busy} onClick={() => input.current?.click()}>
              {logoUrl ? 'Replace logo' : 'Upload logo'}
            </Button>
            {logoUrl && (
              <Button variant="ghost" onClick={remove}>
                Remove
              </Button>
            )}
          </>
        )}
      </div>
      <Toast message={toast} />
    </Card>
  );
}
