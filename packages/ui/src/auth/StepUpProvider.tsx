'use client';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Realm } from '@payvo/schemas';
import { Alert } from '../components/Alert';
import { Button } from '../components/Button';
import { formatCountdown, useSecondsUntil } from '../components/hooks';
import { Modal } from '../components/Modal';
import { OtpInput } from '../components/OtpInput';
import { request } from '../data/http';
import type { OtpIssued } from './api';
import { setStepUpPrompt } from './step-up';

/** Plain request: these calls must never themselves wait on a step-up. */
const call = <T,>(path: string, body: unknown = {}) => request<T>('POST', `/api${path}`, { body });

/**
 * Mounted once in each panel. When a sensitive action needs it, emails the user a code and asks
 * for it; the action then goes through. Cancelling leaves the action refused, with its message.
 */
export function StepUpProvider({ realm, email, children }: { realm: Realm; email: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [challenge, setChallenge] = useState<OtpIssued | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendAt, setResendAt] = useState<number | null>(null);
  const resendLeft = useSecondsUntil(resendAt);
  const settle = useRef<((ok: boolean) => void) | null>(null);

  const finish = useCallback((ok: boolean) => {
    settle.current?.(ok);
    settle.current = null;
    setOpen(false);
    setChallenge(null);
    setCode('');
    setError(null);
  }, []);

  const send = useCallback(async () => {
    const r = await call<OtpIssued>(`/auth/${realm}/step-up`);
    if (!r.ok) return setError(r.error.message);
    setChallenge(r.data);
    setResendAt(Date.now() + r.data.resendInSeconds * 1000);
  }, [realm]);

  useEffect(
    () =>
      setStepUpPrompt(
        () =>
          new Promise<boolean>((resolve) => {
            settle.current = resolve;
            setOpen(true);
            void send();
          }),
      ),
    [send],
  );

  async function verify(full = code) {
    if (!challenge || full.length < 6) return;
    setBusy(true);
    const r = await call(`/auth/${realm}/step-up/verify`, { challengeId: challenge.challengeId, code: full });
    setBusy(false);
    if (r.ok) return finish(true);
    setCode('');
    if (r.error.code === 'OTP_INVALID') {
      const left = r.error.attemptsRemaining;
      setError(typeof left === 'number' ? `Incorrect code. ${left} attempt${left === 1 ? '' : 's'} left.` : 'Incorrect code.');
    } else if (r.error.code === 'OTP_EXPIRED' || r.error.code === 'OTP_LOCKED' || r.error.code === 'OTP_NOT_FOUND') {
      setError(`${r.error.message} Use “Resend code”.`);
    } else {
      setError(r.error.message);
    }
  }

  async function resend() {
    if (!challenge) return send();
    const r = await call<OtpIssued>(`/auth/${realm}/step-up/resend`, { challengeId: challenge.challengeId });
    if (r.ok) {
      setChallenge(r.data);
      setResendAt(Date.now() + r.data.resendInSeconds * 1000);
      setError(null);
    } else if (r.error.code === 'OTP_RESEND_COOLDOWN' && typeof r.error.retryAfterSeconds === 'number') {
      setResendAt(Date.now() + r.error.retryAfterSeconds * 1000);
    } else if (r.error.code === 'OTP_RESEND_LIMIT' || r.error.code === 'OTP_NOT_FOUND') {
      setChallenge(null);
      await send();
    } else {
      setError(r.error.message);
    }
  }

  return (
    <>
      {children}
      {open && (
        <Modal
          title="Confirm it’s you"
          subtitle={
            <>
              This action needs a fresh code. We emailed it to <strong>{email}</strong>.
            </>
          }
          onClose={() => finish(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => finish(false)}>
                Cancel
              </Button>
              <Button loading={busy} disabled={code.length < 6 || !challenge} onClick={() => void verify()}>
                Confirm
              </Button>
            </>
          }
        >
          <form
            className="step-up"
            onSubmit={(e) => {
              e.preventDefault();
              void verify();
            }}
          >
            {error && <Alert tone="err">{error}</Alert>}
            <OtpInput value={code} onChange={setCode} onComplete={(c) => void verify(c)} disabled={busy || !challenge} />
            <div className="resend-row">
              <span>Didn't receive the code?</span>
              {resendLeft > 0 ? (
                <span className="resend-timer" aria-live="off">
                  {formatCountdown(resendLeft)}
                </span>
              ) : (
                <button type="button" className="txt-link" onClick={() => void resend()}>
                  Resend code
                </button>
              )}
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
