'use client';
import { useEffect, useState, type FormEvent } from 'react';
import {
  checkPassword,
  COUNTRY_FLAGS,
  COUNTRY_NAMES,
  countrySchema,
  MONTHLY_VOLUME_LABELS,
  MONTHLY_VOLUMES,
  passwordStrength,
  REFERRAL_SOURCE_LABELS,
  REFERRAL_SOURCES,
  type Country,
  type Realm,
  type SetupStep,
  type SetupTokenType,
} from '@payvo/schemas';
import { Alert } from '../components/Alert';
import { Button } from '../components/Button';
import { PasswordField, SelectField, TextField } from '../components/Field';
import { OtpInput } from '../components/OtpInput';
import { PasswordMeter, PasswordRules } from '../components/PasswordStrength';
import { Toast } from '../components/Toast';
import { formatCountdown, useSecondsUntil, useToast } from '../components/hooks';
import { api, fieldErrors, type ApiError, type OtpIssued } from './api';
import { Logo } from './brand';

/** GET /auth/setup/:token */
export interface SetupInfo {
  type: SetupTokenType;
  realm: Realm;
  email: string;
  fullName: string | null;
  role: string;
  invitedBy: string;
  merchant: { legalName: string; country: Country } | null;
  steps: SetupStep[];
  currentStep: SetupStep;
  expiresAt: string;
}

const STEP_META: Record<SetupStep, { n: string; d: string }> = {
  pw: { n: 'Set Password', d: 'Create a secure password' },
  '2fa': { n: 'Verify Email', d: 'Enter the code we sent' },
  profile: { n: 'Your Profile', d: 'Business details' },
  ok: { n: 'Done', d: 'Access granted' },
};

/** Context copy, from the prototype's D{} table. Recovery-code lines removed (email OTP only). */
const CTX: Record<
  SetupTokenType,
  {
    chip: string;
    label: string;
    pwEye: string;
    pwTitle: string;
    pwSub: string;
    sucTitle: string;
    sucSub: (info: SetupInfo) => string;
    checks: { i: string; c: string; t: (info: SetupInfo) => string }[];
    sucBtn: string;
    redirClass: string;
  }
> = {
  admin: {
    chip: 'Admin account invitation',
    label: 'Activate your\nadmin account',
    pwEye: 'Account Setup',
    pwTitle: 'Create your password',
    pwSub: 'Set a strong password to secure your Payvo Admin account.',
    sucTitle: 'Admin account activated!',
    sucSub: (i) => `Your account is ready. You have been added to the team as ${i.role}.`,
    checks: [
      { i: '✓', c: 'var(--emerald)', t: () => 'Password encrypted and stored securely' },
      { i: '✓', c: 'var(--emerald)', t: () => 'Email verification code required at every sign-in' },
      { i: '✓', c: 'var(--emerald)', t: (i) => `Added to team as ${i.role}` },
    ],
    sucBtn: 'Open Admin Panel →',
    redirClass: 'rt-admin',
  },
  merchant: {
    chip: 'Merchant account invitation',
    label: 'Welcome to\nPayvo',
    pwEye: 'Merchant Setup',
    pwTitle: 'Create your password',
    pwSub: 'Set a strong password for your Payvo merchant account.',
    sucTitle: "You're all set!",
    sucSub: () => 'Your merchant account is ready. Complete onboarding to go live.',
    checks: [
      { i: '✓', c: 'var(--emerald)', t: () => 'Password encrypted and stored securely' },
      { i: '✓', c: 'var(--emerald)', t: () => 'Email verification code required at every sign-in' },
      { i: '🚀', c: 'var(--violet)', t: () => 'Onboarding starts now — ~15 minutes' },
    ],
    sucBtn: 'Start Onboarding →',
    redirClass: 'rt-merchant',
  },
  member: {
    chip: 'Team invitation',
    label: 'Join your\nteam on Payvo',
    pwEye: 'Account Setup',
    pwTitle: 'Create your password',
    pwSub: 'Set a strong password for your Payvo merchant account.',
    sucTitle: "You're in!",
    sucSub: (i) => `You have joined ${i.merchant?.legalName ?? 'the team'} as ${i.role}.`,
    checks: [
      { i: '✓', c: 'var(--emerald)', t: () => 'Password encrypted and stored securely' },
      { i: '✓', c: 'var(--emerald)', t: () => 'Email verification code required at every sign-in' },
      { i: '✓', c: 'var(--emerald)', t: (i) => `Added to the team as ${i.role}` },
    ],
    sucBtn: 'Open Dashboard →',
    redirClass: 'rt-merchant',
  },
  reset: {
    chip: 'Password reset request',
    label: 'Reset your\npassword',
    pwEye: 'Password Reset',
    pwTitle: 'Set a new password',
    pwSub: 'Choose a strong new password for your Payvo account.',
    sucTitle: 'Password updated!',
    sucSub: () => 'Your new password is active. All other sessions have been signed out.',
    checks: [
      { i: '✓', c: 'var(--emerald)', t: () => 'New password encrypted and saved' },
      { i: '✓', c: 'var(--emerald)', t: () => 'All previous sessions invalidated' },
      { i: '✓', c: 'var(--emerald)', t: () => 'Confirmation email sent to your inbox' },
      { i: '📋', c: 'var(--text-3)', t: () => 'Reset recorded in the Audit Log' },
    ],
    sucBtn: 'Back to Sign In →',
    redirClass: 'rt-reset',
  },
};

const TOKEN_ERRORS: Record<string, { title: string; body: string }> = {
  TOKEN_INVALID: { title: 'This link is not valid', body: 'Check that you opened the full link from your email.' },
  TOKEN_EXPIRED: { title: 'This link has expired', body: 'Ask for a new invitation, or request a new password reset link.' },
  TOKEN_USED: { title: 'This link has already been used', body: 'Your account is already set up. Sign in to continue.' },
};

export function SetupFlow({ token, host }: { token: string; host: string }) {
  const [info, setInfo] = useState<SetupInfo | null>(null);
  const [loadErr, setLoadErr] = useState<ApiError | null>(null);
  const [step, setStep] = useState<SetupStep>('pw');

  useEffect(() => {
    void api<SetupInfo>('GET', `/auth/setup/${encodeURIComponent(token)}`).then((r) => {
      if (!r.ok) return setLoadErr(r.error);
      setInfo(r.data);
      // A reload on the 2FA step has no challenge id: re-enter the password to get a new code.
      setStep(r.data.currentStep === '2fa' ? 'pw' : r.data.currentStep);
    });
  }, [token]);

  if (loadErr) {
    const m = TOKEN_ERRORS[loadErr.code] ?? { title: 'Something went wrong', body: loadErr.message };
    return (
      <div className="setup-state">
        <div className="setup-state-card screen">
          <div className="suc-icon reset" aria-hidden>
            !
          </div>
          <h1 className="suc-title">{m.title}</h1>
          <p className="suc-sub">{m.body}</p>
          <a className="btn btn-primary btn-block" href="/login">
            Go to Sign In →
          </a>
        </div>
      </div>
    );
  }
  if (!info) {
    return (
      <div className="setup-state" aria-busy="true">
        <span className="spin" style={{ display: 'block', borderColor: 'var(--violet-mid)', borderTopColor: 'var(--violet)' }} />
        <span className="sr-only">Loading…</span>
      </div>
    );
  }
  return <SetupScreens token={token} host={host} info={info} step={step} setStep={setStep} />;
}

function SetupScreens({
  token,
  host,
  info,
  step,
  setStep,
}: {
  token: string;
  host: string;
  info: SetupInfo;
  step: SetupStep;
  setStep: (s: SetupStep) => void;
}) {
  const ctx = CTX[info.type];
  const idx = info.steps.indexOf(step);
  const [challenge, setChallenge] = useState<OtpIssued | null>(null);
  const [toast, setToast] = useToast();
  const expiresIn = useSecondsUntil(new Date(info.expiresAt).getTime());
  const expClass = expiresIn < 60 ? 'r' : expiresIn < 180 ? 'a' : 'g';
  const base = `/auth/setup/${encodeURIComponent(token)}`;

  return (
    <div className="setup-shell">
      <aside className="setup-left">
        <div className="left-inner">
          <Logo realm={info.realm} />
          <div className="invite-chip">
            <div className="invite-chip-dot" />
            <span>{ctx.chip}</span>
          </div>
          <div className="left-label">{ctx.label}</div>
          <p className="left-sub">
            {info.type === 'reset' ? (
              `Requested for your Payvo ${info.realm === 'admin' ? 'Admin' : 'merchant'} account.`
            ) : (
              <>
                You have been invited to join Payvo as <strong>{info.role}</strong>.
              </>
            )}
          </p>
          <ol className="left-steps">
            {info.steps.map((s, i) => (
              <li key={s} className={`ls-item ${i < idx ? 'done' : i === idx ? 'active' : ''}`}>
                <div className="ls-dot">{i < idx ? '✓' : i + 1}</div>
                <div className="ls-text">
                  <div className="ls-name">{s === 'pw' && info.type === 'reset' ? 'Set New Password' : STEP_META[s].n}</div>
                  <div className="ls-desc">{STEP_META[s].d}</div>
                </div>
              </li>
            ))}
          </ol>
          <div className="left-meta">
            <div className="lm-row">
              <span className="lm-k">Sent to</span>
              <span className="lm-v">{info.email}</span>
            </div>
            {info.merchant && (
              <div className="lm-row">
                <span className="lm-k">Business</span>
                <span className="lm-v">{info.merchant.legalName}</span>
              </div>
            )}
            <div className="lm-row">
              <span className="lm-k">Role</span>
              <span className="lm-v">{info.role}</span>
            </div>
            <div className="lm-row">
              <span className="lm-k">{info.type === 'reset' ? 'Requested by' : 'Invited by'}</span>
              <span className="lm-v">{info.invitedBy}</span>
            </div>
            <div className="lm-row">
              <span className="lm-k">Platform</span>
              <span className="lm-v">
                <code>{host}</code>
              </span>
            </div>
            {step !== 'ok' && (
              <div className="expiry-row">
                <div className={`exp-dot ${expClass}`} />
                <span className="exp-label">Link expires in</span>
                <span className={`exp-timer ${expClass === 'g' ? '' : expClass}`}>{formatCountdown(expiresIn)}</span>
              </div>
            )}
          </div>
        </div>
      </aside>

      <main className="setup-right">
        <ol className="prog-bar" aria-label="Progress">
          {info.steps.map((s, i) => (
            <li key={s} style={{ display: 'contents' }}>
              <div className={`pb-step ${i < idx ? 'done' : i === idx ? 'active' : ''}`} aria-current={i === idx ? 'step' : undefined}>
                <div className="pb-num">{i < idx ? '✓' : i + 1}</div>
                <div className="pb-label">{STEP_META[s].n}</div>
              </div>
              {i < info.steps.length - 1 && <div className={`pb-line${i < idx ? ' done' : ''}`} />}
            </li>
          ))}
        </ol>
        <div className="form-scroll">
          <div className="form-wrap">
            {step === 'pw' && (
              <PasswordStep
                info={info}
                base={base}
                reentry={info.currentStep === '2fa' && !challenge}
                onDone={(next, c) => {
                  if (c) setChallenge(c);
                  setStep(next);
                }}
              />
            )}
            {step === '2fa' && challenge && (
              <OtpStep
                info={info}
                base={base}
                challenge={challenge}
                onChallenge={(c) => {
                  setChallenge(c);
                  setToast(`New code sent to ${info.email}`);
                }}
                onBack={() => setStep('pw')}
                onDone={(next) => setStep(next)}
              />
            )}
            {step === 'profile' && <ProfileStep info={info} base={base} onDone={() => setStep('ok')} />}
            {step === 'ok' && (
              <div className="screen">
                <div className={`suc-icon ${info.type}`} aria-hidden>
                  ✓
                </div>
                <h1 className="suc-title">{ctx.sucTitle}</h1>
                <p className="suc-sub">{ctx.sucSub(info)}</p>
                <ul className="check-list">
                  {ctx.checks.map((c) => (
                    <li key={c.t(info)} className="check-item">
                      <span className="ci-icon" style={{ color: c.c }} aria-hidden>
                        {c.i}
                      </span>
                      <span>{c.t(info)}</span>
                    </li>
                  ))}
                </ul>
                <a className="btn btn-primary btn-block" href={info.type === 'reset' ? '/login' : '/'}>
                  {ctx.sucBtn}
                </a>
                <div className="redir-note">
                  You will be redirected to
                  <br />
                  <span className={`redir-tag ${ctx.redirClass}`}>{host}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
      <Toast message={toast} />
    </div>
  );
}

function PasswordStep({
  info,
  base,
  reentry,
  onDone,
}: {
  info: SetupInfo;
  base: string;
  reentry: boolean;
  onDone: (next: SetupStep, challenge?: OtpIssued) => void;
}) {
  const ctx = CTX[info.type];
  const isReset = info.type === 'reset';
  const [first, last] = splitName(info.fullName);
  const [firstName, setFirstName] = useState(first);
  const [lastName, setLastName] = useState(last);
  const [pw, setPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!isReset && !firstName.trim()) next.firstName = 'Required';
    if (!isReset && !lastName.trim()) next.lastName = 'Required';
    // The server requires all four rules (docs/02), so the UI does too.
    if (passwordStrength(pw) < 4) next.password = describeMissing(pw);
    if (!confirm || pw !== confirm) next.confirm = 'Passwords do not match';
    setErrs(next);
    setAlert(Object.keys(next).length ? 'Please fix the errors below and try again.' : null);
    if (Object.keys(next).length) return;

    setBusy(true);
    const r = await api<{ next: SetupStep } & Partial<OtpIssued>>(
      'POST',
      `${base}/password`,
      isReset ? { password: pw } : { password: pw, firstName: firstName.trim(), lastName: lastName.trim() },
    );
    setBusy(false);
    if (!r.ok) {
      if (r.error.code === 'VALIDATION_FAILED') {
        const fe = fieldErrors(r.error);
        setErrs({ firstName: fe.firstName ?? '', lastName: fe.lastName ?? '', password: fe.password ?? '' });
        return setAlert('Please fix the errors below and try again.');
      }
      return setAlert(TOKEN_ERRORS[r.error.code]?.title ?? r.error.message);
    }
    const d = r.data;
    onDone(d.next, d.challengeId ? { challengeId: d.challengeId, expiresInSeconds: d.expiresInSeconds!, resendInSeconds: d.resendInSeconds! } : undefined);
  }

  return (
    <form className="screen" onSubmit={submit} noValidate>
      <div className="scr-eyebrow">{ctx.pwEye}</div>
      <h1 className="scr-title">{ctx.pwTitle}</h1>
      <p className="scr-sub">{ctx.pwSub}</p>
      {reentry && !alert && <Alert tone="info">Re-enter your password and we'll email you a new verification code.</Alert>}
      {alert && <Alert tone="err">{alert}</Alert>}
      {!isReset && (
        <div className="field-row">
          <TextField label="First Name *" placeholder="Sarah" autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} error={errs.firstName || undefined} />
          <TextField label="Last Name *" placeholder="Tan" autoComplete="family-name" value={lastName} onChange={(e) => setLastName(e.target.value)} error={errs.lastName || undefined} />
        </div>
      )}
      <TextField label="Email Address" type="email" value={info.email} readOnly hint={isReset ? 'The account this reset link was sent to' : 'Pre-filled from your invite · cannot be changed'} autoComplete="username" />
      <div className="sdiv">Password</div>
      <PasswordField
        label="New Password *"
        placeholder="Minimum 12 characters"
        autoComplete="new-password"
        value={pw}
        onChange={(e) => setPw(e.target.value)}
        error={errs.password || undefined}
        below={<PasswordMeter value={pw} />}
        autoFocus
      />
      <PasswordField
        label="Confirm Password *"
        placeholder="Repeat your password"
        autoComplete="new-password"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        error={errs.confirm}
      />
      <PasswordRules value={pw} />
      <div style={{ marginTop: '1.5rem' }}>
        <Button type="submit" block loading={busy}>
          Continue →
        </Button>
      </div>
    </form>
  );
}

function OtpStep({
  info,
  base,
  challenge,
  onChallenge,
  onBack,
  onDone,
}: {
  info: SetupInfo;
  base: string;
  challenge: OtpIssued;
  onChallenge: (c: OtpIssued) => void;
  onBack: () => void;
  onDone: (next: SetupStep) => void;
}) {
  const [code, setCode] = useState('');
  const [codeErr, setCodeErr] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [issuedAt, setIssuedAt] = useState(() => Date.now());
  const [resendAt, setResendAt] = useState(() => Date.now() + challenge.resendInSeconds * 1000);
  const expiresIn = useSecondsUntil(issuedAt + challenge.expiresInSeconds * 1000);
  const resendIn = useSecondsUntil(resendAt);

  async function verify(full = code) {
    if (full.length < 6 || busy) return;
    setBusy(true);
    const r = await api<{ next: SetupStep }>('POST', `${base}/otp/verify`, { challengeId: challenge.challengeId, code: full });
    setBusy(false);
    if (r.ok) return onDone(r.data.next);
    setCode('');
    setCodeErr(true);
    setTimeout(() => setCodeErr(false), 700);
    const e = r.error;
    setAlert(
      e.code === 'OTP_INVALID'
        ? `Incorrect code — please check your email and try again. ${e.attemptsRemaining} attempt${e.attemptsRemaining === 1 ? '' : 's'} remaining.`
        : e.code === 'OTP_EXPIRED'
          ? 'This code has expired. Request a new one.'
          : e.code === 'OTP_LOCKED'
            ? 'Too many incorrect attempts. Request a new code.'
            : (TOKEN_ERRORS[e.code]?.title ?? e.message),
    );
  }

  async function resend() {
    const r = await api<OtpIssued>('POST', `${base}/otp/resend`, { challengeId: challenge.challengeId });
    if (r.ok) {
      setIssuedAt(Date.now());
      setResendAt(Date.now() + r.data.resendInSeconds * 1000);
      setCode('');
      setAlert(null);
      onChallenge(r.data);
    } else if (r.error.retryAfterSeconds) {
      setResendAt(Date.now() + r.error.retryAfterSeconds * 1000);
    } else {
      setAlert(r.error.code === 'OTP_RESEND_LIMIT' ? 'Too many codes requested. Go back and re-enter your password.' : r.error.message);
    }
  }

  return (
    <form
      className="screen"
      onSubmit={(e) => {
        e.preventDefault();
        void verify();
      }}
    >
      <div className="scr-eyebrow">Verification</div>
      <h1 className="scr-title">Verify your email</h1>
      <p className="scr-sub">
        We sent a 6-digit code to <strong>{info.email}</strong>. Enter it below to confirm your identity.
      </p>
      <div className="sent-card">
        <div className="sent-card-icon" aria-hidden>
          📧
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="sent-card-title">Code sent to your email</div>
          <div className="sent-card-email">{info.email}</div>
        </div>
        <div className="sent-badge">Sent</div>
      </div>
      <div className="field-label">Enter 6-digit code</div>
      <OtpInput value={code} onChange={setCode} onComplete={(c) => void verify(c)} error={codeErr} disabled={busy} />
      {alert && (
        <div style={{ marginTop: '.75rem' }}>
          <Alert tone="err">{alert}</Alert>
        </div>
      )}
      <div className="otp-meta">
        <span>
          Code expires in{' '}
          <span className="mono" style={{ color: expiresIn < 60 ? 'var(--coral)' : undefined }}>
            {formatCountdown(expiresIn)}
          </span>
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: '.375rem' }}>
          <span>Didn't get it?</span>
          {resendIn > 0 ? (
            <span>
              in <span className="mono">{formatCountdown(resendIn)}</span>
            </span>
          ) : (
            <button type="button" className="txt-link" onClick={() => void resend()}>
              Resend code
            </button>
          )}
        </span>
      </div>
      <div className="sec-note">
        <span aria-hidden>🔒</span>
        <span>
          This code is valid for <strong>10 minutes</strong> and can be used once. Check your spam folder if you don't see it.
        </span>
      </div>
      <Button type="submit" block loading={busy} disabled={code.length < 6}>
        Verify &amp; Continue →
      </Button>
      <Button variant="default" block className="btn-mt" onClick={onBack}>
        ← Back
      </Button>
    </form>
  );
}

function ProfileStep({ info, base, onDone }: { info: SetupInfo; base: string; onDone: () => void }) {
  const [phone, setPhone] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [legalName, setLegalName] = useState(info.merchant?.legalName ?? '');
  const [country, setCountry] = useState<Country>(info.merchant?.country ?? 'SG');
  const [monthlyVolume, setVolume] = useState<(typeof MONTHLY_VOLUMES)[number]>('100K_500K');
  const [referralSource, setReferral] = useState<(typeof REFERRAL_SOURCES)[number] | ''>('');
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!legalName.trim()) return setErrs({ legalName: 'Required' });
    setErrs({});
    setBusy(true);
    const r = await api('POST', `${base}/profile`, {
      phone,
      jobTitle,
      legalName,
      country,
      monthlyVolume,
      ...(referralSource ? { referralSource } : {}),
    });
    setBusy(false);
    if (r.ok) return onDone();
    if (r.error.code === 'VALIDATION_FAILED') setErrs(fieldErrors(r.error));
    setAlert(TOKEN_ERRORS[r.error.code]?.title ?? r.error.message);
  }

  return (
    <form className="screen" onSubmit={submit} noValidate>
      <div className="scr-eyebrow">Your Profile</div>
      <h1 className="scr-title">Tell us about your business</h1>
      <p className="scr-sub">A few details to configure your merchant account correctly.</p>
      {alert && <Alert tone="err">{alert}</Alert>}
      <div className="field-row">
        <TextField label="Phone Number" type="tel" autoComplete="tel" placeholder="+65 9123 4567" value={phone} onChange={(e) => setPhone(e.target.value)} error={errs.phone} />
        <TextField label="Job Title" autoComplete="organization-title" placeholder="CEO, CTO, CFO..." value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} error={errs.jobTitle} />
      </div>
      <TextField
        label="Business Legal Name *"
        placeholder="e.g. TechStore Pte Ltd"
        autoComplete="organization"
        value={legalName}
        onChange={(e) => setLegalName(e.target.value)}
        hint="Exactly as on your business registration certificate"
        error={errs.legalName}
      />
      <div className="field-row">
        <SelectField label="Country" value={country} onChange={(e) => setCountry(e.target.value as Country)}>
          {countrySchema.options.map((c) => (
            <option key={c} value={c}>
              {COUNTRY_FLAGS[c]} {COUNTRY_NAMES[c]}
            </option>
          ))}
        </SelectField>
        <SelectField label="Expected Monthly Volume" value={monthlyVolume} onChange={(e) => setVolume(e.target.value as typeof monthlyVolume)}>
          {MONTHLY_VOLUMES.map((v) => (
            <option key={v} value={v}>
              {MONTHLY_VOLUME_LABELS[v]}
            </option>
          ))}
        </SelectField>
      </div>
      <SelectField label="How did you hear about Payvo?" value={referralSource} onChange={(e) => setReferral(e.target.value as typeof referralSource)}>
        <option value="">Select…</option>
        {REFERRAL_SOURCES.map((v) => (
          <option key={v} value={v}>
            {REFERRAL_SOURCE_LABELS[v]}
          </option>
        ))}
      </SelectField>
      <Button type="submit" block loading={busy} style={{ marginTop: '.75rem' }}>
        Continue →
      </Button>
    </form>
  );
}

function splitName(full: string | null): [string, string] {
  if (!full) return ['', ''];
  const i = full.indexOf(' ');
  return i < 0 ? [full, ''] : [full.slice(0, i), full.slice(i + 1)];
}

function describeMissing(pw: string): string {
  const c = checkPassword(pw);
  const missing = [!c.length && '12+ characters', !c.upper && 'an uppercase letter', !c.number && 'a number', !c.special && 'a special character'].filter(Boolean);
  return `Password needs ${missing.join(', ')}`;
}
