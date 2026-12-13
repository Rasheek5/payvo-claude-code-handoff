'use client';
import { useState, type FormEvent } from 'react';
import { emailSchema, type Realm } from '@payvo/schemas';
import { Alert } from '../components/Alert';
import { Button } from '../components/Button';
import { PasswordField, TextField } from '../components/Field';
import { OtpInput } from '../components/OtpInput';
import { Toast } from '../components/Toast';
import { formatCountdown, useSecondsUntil, useToast } from '../components/hooks';
import { api, type OtpIssued } from './api';
import { CountryPills, Logo } from './brand';

/**
 * payvo-login.html: Sign in -> 2FA (email OTP) -> [Forgot email -> Check inbox].
 * "New password" and "Success" happen on the setup page (/setup/:token, type=reset).
 * Removed from the prototype: demo credentials, "authenticator app / SMS" copy, "remember device".
 */
type Screen = 'login' | '2fa' | 'forgot' | 'sent';

const COPY: Record<Realm, { eyebrow: string; sub: string; footer: string[]; forgotFooter: string[]; lostInbox: string }> = {
  admin: {
    eyebrow: 'Admin Portal',
    sub: 'Sign in to your Payvo admin account.',
    footer: ['Payvo Admin Portal is for authorised personnel only.', 'Unauthorised access is monitored and logged.'],
    forgotFooter: ['Only Payvo admin accounts can reset passwords here.', 'Merchant accounts have a separate portal.'],
    lostInbox: 'Lost access to your inbox? Contact your Super Admin.',
  },
  merchant: {
    eyebrow: 'Merchant Dashboard',
    sub: 'Sign in to your Payvo merchant account.',
    footer: ['Payvo merchant accounts are created by invitation.', 'Every sign-in is recorded for your security.'],
    forgotFooter: ['Only Payvo merchant accounts can reset passwords here.', 'Payvo staff sign in at admin.payvo.io.'],
    lostInbox: 'Lost access to your inbox? Contact Payvo support.',
  },
};

export function LoginFlow({ realm, host, onSignedIn }: { realm: Realm; host: string; onSignedIn?: () => void }) {
  const copy = COPY[realm];
  const [screen, setScreen] = useState<Screen>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errs, setErrs] = useState<{ email?: string; password?: string }>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState<OtpIssued | null>(null);
  const [resendAt, setResendAt] = useState<number | null>(null);
  const [code, setCode] = useState('');
  const [codeErr, setCodeErr] = useState(false);
  const [toast, setToast] = useToast();
  const resendLeft = useSecondsUntil(resendAt);

  const go = (s: Screen) => {
    setAlert(null);
    setErrs({});
    setScreen(s);
  };

  const startChallenge = (c: OtpIssued) => {
    setChallenge(c);
    setResendAt(Date.now() + c.resendInSeconds * 1000);
    setCode('');
    setCodeErr(false);
  };

  async function signIn(e: FormEvent) {
    e.preventDefault();
    const next: typeof errs = {};
    if (!emailSchema.safeParse(email).success) next.email = 'Please enter a valid email address';
    if (!password) next.password = 'Password is required';
    setErrs(next);
    setAlert(null);
    if (next.email || next.password) return;
    setBusy(true);
    const r = await api<OtpIssued>('POST', `/auth/${realm}/login`, { email, password });
    setBusy(false);
    if (!r.ok) return setAlert(r.error.code === 'INVALID_CREDENTIALS' ? 'Incorrect email or password. Please try again.' : r.error.message);
    startChallenge(r.data);
    go('2fa');
  }

  async function verify(full = code) {
    if (!challenge || full.length < 6 || busy) return;
    setBusy(true);
    setAlert(null);
    const r = await api<{ user: unknown }>('POST', `/auth/${realm}/otp/verify`, { challengeId: challenge.challengeId, code: full });
    if (r.ok) {
      if (onSignedIn) onSignedIn();
      else window.location.assign('/');
      return;
    }
    setBusy(false);
    setCode('');
    setCodeErr(true);
    setTimeout(() => setCodeErr(false), 700);
    const e = r.error;
    if (e.code === 'OTP_INVALID') {
      setAlert(`Incorrect code. Please try again. ${e.attemptsRemaining} attempt${e.attemptsRemaining === 1 ? '' : 's'} remaining.`);
    } else if (e.code === 'OTP_EXPIRED' || e.code === 'OTP_LOCKED') {
      setAlert(e.code === 'OTP_EXPIRED' ? 'This code has expired. Request a new one.' : 'Too many incorrect attempts. Request a new code.');
    } else if (e.code === 'OTP_NOT_FOUND') {
      setAlert('This code is no longer valid. Please sign in again.');
    } else {
      setAlert(e.message);
    }
  }

  async function resend() {
    if (!challenge) return;
    const r = await api<OtpIssued>('POST', `/auth/${realm}/otp/resend`, { challengeId: challenge.challengeId });
    if (r.ok) {
      startChallenge(r.data);
      setAlert(null);
      setToast(`New code sent to ${email}`);
    } else if (r.error.code === 'OTP_RESEND_COOLDOWN' && r.error.retryAfterSeconds) {
      setResendAt(Date.now() + r.error.retryAfterSeconds * 1000);
    } else {
      setAlert(r.error.code === 'OTP_RESEND_LIMIT' ? 'Too many codes requested. Please sign in again.' : r.error.message);
    }
  }

  async function sendReset(e?: FormEvent) {
    e?.preventDefault();
    if (!emailSchema.safeParse(email).success) return setErrs({ email: 'Please enter a valid email address' });
    setErrs({});
    setBusy(true);
    const r = await api('POST', `/auth/${realm}/forgot`, { email });
    setBusy(false);
    if (!r.ok) return setAlert(r.error.message);
    setResendAt(Date.now() + 30_000);
    if (screen === 'sent') setToast('Reset link resent');
    go('sent');
  }

  return (
    <div className="login-shell">
      <aside className="brand-panel">
        <div className="brand-top">
          <Logo realm={realm} />
          <h2 className="brand-headline">
            One platform.
            <br />
            <em>Seven markets.</em>
            <br />
            Full control.
          </h2>
          <p className="brand-sub">
            The payment orchestration layer for Southeast Asia and India. Route smarter, settle faster, see everything.
          </p>
          <CountryPills />
        </div>
      </aside>

      <main className="form-panel">
        <div className="form-box">
          {screen === 'login' && (
            <form className="screen" onSubmit={signIn} noValidate>
              <div className="form-eyebrow">{copy.eyebrow}</div>
              <h1 className="form-title">Welcome back</h1>
              <p className="form-sub">{copy.sub}</p>
              {alert && <Alert tone="err">{alert}</Alert>}
              <TextField
                label="Email Address"
                type="email"
                autoComplete="email"
                placeholder={realm === 'admin' ? 'arjun@payvo.io' : 'you@company.com'}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                error={errs.email}
                autoFocus
              />
              <PasswordField
                label="Password"
                labelAside={
                  <button type="button" className="txt-link" onClick={() => go('forgot')}>
                    Forgot password?
                  </button>
                }
                autoComplete="current-password"
                placeholder="••••••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                error={errs.password}
              />
              <Button type="submit" block loading={busy}>
                Sign In →
              </Button>
              <div className="tfa-note">
                <span aria-hidden>🔐</span>
                <span>
                  After signing in, we'll email you a <strong>6-digit verification code</strong>.
                </span>
              </div>
              <div className="form-footer">
                {copy.footer[0]}
                <br />
                {copy.footer[1]}
              </div>
            </form>
          )}

          {screen === '2fa' && (
            <form
              className="screen"
              onSubmit={(e) => {
                e.preventDefault();
                void verify();
              }}
            >
              <button type="button" className="btn-back" onClick={() => go('login')}>
                ← Back to sign in
              </button>
              <div className="step-dots" aria-hidden>
                <div className="step-dot done" />
                <div className="step-dot active" />
              </div>
              <div className="form-eyebrow">Two-factor Authentication</div>
              <h1 className="form-title">Enter your code</h1>
              <p className="form-sub">
                Enter the 6-digit code we emailed to <strong>{email}</strong>. It expires in 10 minutes.
              </p>
              {alert && <Alert tone="err">{alert}</Alert>}
              <OtpInput value={code} onChange={setCode} onComplete={(c) => void verify(c)} error={codeErr} disabled={busy} />
              <Button type="submit" block loading={busy} disabled={code.length < 6}>
                Verify Code →
              </Button>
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
              <div className="form-footer">
                Check your spam folder if the email hasn't arrived.
                <br />
                {copy.lostInbox}
              </div>
            </form>
          )}

          {screen === 'forgot' && (
            <form className="screen" onSubmit={sendReset} noValidate>
              <button type="button" className="btn-back" onClick={() => go('login')}>
                ← Back to sign in
              </button>
              <div className="step-dots" aria-hidden>
                <div className="step-dot active" />
                <div className="step-dot" />
                <div className="step-dot" />
                <div className="step-dot" />
              </div>
              <div className="form-eyebrow">Password Reset</div>
              <h1 className="form-title">
                Forgot your
                <br />
                password?
              </h1>
              <p className="form-sub">
                No problem. Enter your {realm} email and we'll send you a secure reset link valid for <strong>15 minutes</strong>.
              </p>
              {alert && <Alert tone="err">{alert}</Alert>}
              <TextField
                label={realm === 'admin' ? 'Admin Email Address' : 'Email Address'}
                type="email"
                autoComplete="email"
                placeholder={realm === 'admin' ? 'arjun@payvo.io' : 'you@company.com'}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                error={errs.email}
                autoFocus
              />
              <Alert tone="info" icon="🔒">
                For security, we <strong>never confirm</strong> whether an email exists. If it's registered, you'll receive a link
                shortly.
              </Alert>
              <Button type="submit" block loading={busy}>
                Send Reset Link →
              </Button>
              <div className="form-footer">
                {copy.forgotFooter[0]}
                <br />
                {copy.forgotFooter[1]}
              </div>
            </form>
          )}

          {screen === 'sent' && (
            <div className="screen">
              <div className="step-dots" aria-hidden>
                <div className="step-dot done" />
                <div className="step-dot active" />
                <div className="step-dot" />
                <div className="step-dot" />
              </div>
              <div className="email-illus" aria-hidden>
                📧
              </div>
              <h1 className="form-title">Check your inbox</h1>
              <p className="form-sub">
                If an account exists for
                <br />
                <strong>{email}</strong>, we've sent a password reset link.
                <br />
                The link expires in <strong>15 minutes</strong>. Check your spam folder if you don't see it.
              </p>
              <div className="next-steps">
                <div className="next-steps-title">What happens next</div>
                <ol>
                  <li>
                    <span>1</span>
                    <span>
                      Open the email from <strong>no-reply@payvo.io</strong>
                    </span>
                  </li>
                  <li>
                    <span>2</span>
                    <span>
                      Click the <strong>Reset password</strong> button
                    </span>
                  </li>
                  <li>
                    <span>3</span>
                    <span>Set your new password — it'll be valid immediately</span>
                  </li>
                </ol>
              </div>
              <div className="resend-row" style={{ marginBottom: '1.25rem' }}>
                <span>Didn't get the email?</span>
                {resendLeft > 0 ? (
                  <span className="resend-timer">Resend in {formatCountdown(resendLeft)}</span>
                ) : (
                  <button type="button" className="txt-link" onClick={() => void sendReset()}>
                    Resend link
                  </button>
                )}
              </div>
              <Button variant="soft" block onClick={() => go('forgot')}>
                Use a different email
              </Button>
              <div style={{ textAlign: 'center', marginTop: '.875rem' }}>
                <button type="button" className="txt-link" onClick={() => go('login')}>
                  ← Back to sign in
                </button>
              </div>
            </div>
          )}
        </div>
        <div className="panel-bottom-brand">
          © {new Date().getFullYear()} Payvo Technologies Pte Ltd · {host}
        </div>
      </main>
      <Toast message={toast} />
    </div>
  );
}
