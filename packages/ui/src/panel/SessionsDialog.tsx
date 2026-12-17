'use client';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Realm, SessionInfo } from '@payvo/schemas';
import { api } from '../auth/api';
import { Alert } from '../components/Alert';
import { Button } from '../components/Button';
import { formatDateTime } from '../components/format';
import { Modal } from '../components/Modal';
import { apiKey, useApiQuery } from '../data/query';

/** "Chrome on macOS" from a user agent; good enough to recognise your own devices. */
export function describeDevice(ua: string | null): string {
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : null;
  return os ? `${browser} on ${os}` : browser;
}

/** Where you're signed in (docs/SECURITY.md, S2): sign out a lost device, or everywhere else. */
export function SessionsDialog({ realm, onClose }: { realm: Realm; onClose: () => void }) {
  const path = `/auth/${realm}/sessions`;
  const sessions = useApiQuery<SessionInfo[]>(path, { staleTime: 0 });
  const queries = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(key: string, method: 'DELETE' | 'POST', target: string) {
    setBusy(key);
    setError(null);
    const r = await api(method, target);
    setBusy(null);
    if (!r.ok) setError(r.error.message);
    await queries.invalidateQueries({ queryKey: apiKey(path) });
  }

  const list = sessions.data ?? [];
  const others = list.filter((s) => !s.current).length;

  return (
    <Modal
      wide
      title="Your sessions"
      subtitle="Browsers signed in to your account. Sign out any you don’t recognise, then change your password."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button variant="danger-soft" disabled={!others} loading={busy === 'all'} onClick={() => void run('all', 'POST', `${path}/revoke-others`)}>
            Sign out all other sessions
          </Button>
        </>
      }
    >
      {error && <Alert tone="err">{error}</Alert>}
      {sessions.isError && <Alert tone="err">{sessions.error.error.message}</Alert>}
      <table className="tbl">
        <thead>
          <tr>
            <th>Device</th>
            <th>IP address</th>
            <th>Signed in</th>
            <th>Last active</th>
            <th aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {sessions.isPending && (
            <tr>
              <td colSpan={5} className="tbl-empty">
                Loading…
              </td>
            </tr>
          )}
          {list.map((s) => (
            <tr key={s.id}>
              <td className="td-bold">
                {describeDevice(s.userAgent)}
                {s.current && <span className="badge b-green">This browser</span>}
              </td>
              <td className="td-mono">{s.ip ?? '—'}</td>
              <td className="td-sub">{formatDateTime(s.createdAt)}</td>
              <td className="td-sub">{s.current ? 'Now' : formatDateTime(s.lastSeenAt)}</td>
              <td className="td-actions">
                {!s.current && (
                  <Button size="sm" variant="danger-soft" loading={busy === s.id} onClick={() => void run(s.id, 'DELETE', `${path}/${s.id}`)}>
                    Sign out
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}
