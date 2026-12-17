'use client';
import {
  formatMoney,
  isBankMethod,
  type BankMethod,
  type CheckoutAction,
  type CheckoutMethod,
  type CheckoutSdkSignal,
  type PublicCheckoutView,
  type SimulateOutcome,
} from '@payvo/schemas';
import type { ApiError } from '@payvo/ui/auth';
import { useSecondsUntil, useToast } from '@payvo/ui';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { CheckoutHeader } from './CheckoutHeader';
import { PayFooter } from './PayFooter';
import { Sheet } from './Sheet';
import { BankScreen } from './screens/BankScreen';
import { CardScreen } from './screens/CardScreen';
import { MethodSelect } from './screens/MethodSelect';
import { PayNowScreen } from './screens/PayNowScreen';
import {
  ExpiredScreen,
  FailureScreen,
  ProcessingScreen,
  ReviewScreen,
  SuccessScreen,
} from './screens/ResultScreens';
import { ThreeDSScreen } from './screens/ThreeDSScreen';
import { UpiScreen } from './screens/UpiScreen';
import { checkoutApi, newAttemptKey } from '@/lib/checkout-api';
import { upiOutcome, type TEST_CARDS } from '@payvo/schemas';
import { readSdkContext, signalSdk, type SdkContext } from '@/lib/sdk';
import { openRazorpay } from '@/lib/vendor-sdk';

type TestCard = (typeof TEST_CARDS)[string];
type Screen =
  | { name: 'methods' }
  | { name: 'card' | 'upi' | 'paynow' }
  | { name: '3ds'; card: TestCard }
  | { name: 'bank'; method: BankMethod }
  | { name: 'processing' }
  | { name: 'review' }
  | { name: 'success' }
  | { name: 'failure' }
  | { name: 'expired' };

/** A started payment and what the page must do to complete it. */
interface Attempt {
  method: CheckoutMethod;
  paymentId: string;
  action: CheckoutAction;
}

/**
 * A payment a risk rule held for review (Phase 8): once staff approve it, the page starts the
 * same attempt again (same idempotency key) to get the vendor's next step. Kept in
 * sessionStorage so a refresh while waiting can still resume.
 */
interface HeldAttempt {
  paymentId: string;
  method: CheckoutMethod;
  attemptKey: string;
  bank: { id: string; name: string } | null;
}
const heldKey = (sessionId: string) => `payvo:held:${sessionId}`;

function loadHeld(sessionId: string, paymentId: string): HeldAttempt | null {
  try {
    const held = JSON.parse(
      sessionStorage.getItem(heldKey(sessionId)) ?? 'null',
    ) as HeldAttempt | null;
    return held?.paymentId === paymentId ? held : null;
  } catch {
    return null;
  }
}

/** Long enough for the prototype's step animation to play out. */
const SIMULATED_PROCESSING_MS = 2400;
const SIMULATED_REDIRECT_MS = 1200;
const POLL_MS = 3000;
const WAITING_LONG_MS = 60_000;
/** In an SDK, the success screen shows this long before the app takes over. */
const SDK_SUCCESS_PAUSE_MS = 1500;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Where a session in a final state (or with a failed attempt) belongs. */
function resultOf(s: PublicCheckoutView): Screen | null {
  if (s.status === 'complete') return { name: 'success' };
  if (s.status === 'expired') return { name: 'expired' };
  if (s.payment?.status === 'failed') return { name: 'failure' };
  return null;
}

/** Back from a bank or vendor window (`?payment=`), or a payment already processing: keep waiting for it. */
function awaitedPayment(s: PublicCheckoutView, returnedPaymentId: string | null): string | null {
  const p = s.payment;
  if (!p || resultOf(s)) return null;
  return p.status === 'processing' || (p.id === returnedPaymentId && p.status === 'pending')
    ? p.id
    : null;
}

/**
 * Hosted checkout (port of payvo-checkout.html). Screens follow docs/05: select method ->
 * method screen -> processing -> success | failure | expired; failure offers another method.
 */
export function Checkout({
  initial,
  returnedPaymentId,
}: {
  initial: PublicCheckoutView;
  returnedPaymentId: string | null;
}) {
  const [session, setSession] = useState(initial);
  const [screen, setScreen] = useState<Screen>(
    () =>
      resultOf(initial) ??
      (initial.payment?.status === 'in_review'
        ? { name: 'review' }
        : awaitedPayment(initial, returnedPaymentId)
          ? { name: 'processing' }
          : { name: 'methods' }),
  );
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  /** Payment being followed with the vendor (sync polling). */
  const [polling, setPolling] = useState<string | null>(() =>
    awaitedPayment(initial, returnedPaymentId),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waitingLong, setWaitingLong] = useState(false);
  const [toast, setToast] = useToast(2800);
  /** One idempotency key per method until that attempt fails: re-opening a method resumes its payment. */
  const attemptKeys = useRef<Partial<Record<CheckoutMethod, string>>>({});
  /** Set when a Payvo SDK opened the page: leaving then signals the app instead of redirecting. */
  const sdk = useRef<SdkContext | null>(null);
  const id = session.id;

  useEffect(() => {
    sdk.current = readSdkContext(initial, new URLSearchParams(window.location.search), sessionStorage);
  }, [initial]);

  const show = useCallback((next: Screen) => {
    setScreen(next);
    setBusy(false);
    if (next.name === 'success' || next.name === 'failure' || next.name === 'expired')
      setPolling(null);
    if (next.name === 'failure') {
      attemptKeys.current = {};
      setAttempt(null);
    }
  }, []);

  /** Takes a fresh session view; moves to its result screen if it has one. */
  const apply = useCallback(
    (s: PublicCheckoutView) => {
      setSession(s);
      const result = resultOf(s);
      if (result) show(result);
      return result;
    },
    [show],
  );

  const refresh = useCallback(async () => {
    const r = await checkoutApi.get(id);
    if (r.ok) apply(r.data);
  }, [id, apply]);

  const onApiError = useCallback(
    (e: ApiError) => {
      setBusy(false);
      if (e.code === 'CHECKOUT_CLOSED') return void refresh();
      setError(e.message);
      setPolling(null);
      setScreen((s) => (s.name === 'processing' ? { name: 'methods' } : s));
    },
    [refresh],
  );

  // ── payments ──

  const begin = async (
    method: CheckoutMethod,
    bank?: { id: string; name: string },
    resumeKey?: string,
  ): Promise<Attempt | null> => {
    setError(null);
    // A bank choice can change between presses, so each press of "Continue to Bank" is a new attempt.
    const attemptKey =
      resumeKey ?? (bank ? newAttemptKey() : (attemptKeys.current[method] ??= newAttemptKey()));
    const r = await checkoutApi.start(id, {
      method,
      attemptKey,
      ...(bank ? { bank: bank.id } : {}),
    });
    if (!r.ok) {
      onApiError(r.error);
      // A method screen without a payment can't continue; the bank screen can retry as is.
      if (!bank) setScreen({ name: 'methods' });
      return null;
    }
    const { session: s, action } = r.data;
    if (apply(s)) return null;
    if (s.payment?.status === 'in_review') {
      const held: HeldAttempt = { paymentId: s.payment.id, method, attemptKey, bank: bank ?? null };
      sessionStorage.setItem(heldKey(id), JSON.stringify(held));
      show({ name: 'review' });
      return null;
    }
    if (!action || !s.payment) {
      setError('This payment method is unavailable right now. Please choose another.');
      show({ name: 'methods' });
      return null;
    }
    const a = { method, paymentId: s.payment.id, action };
    setAttempt(a);
    return a;
  };

  const pick = (method: CheckoutMethod) => {
    setError(null);
    setAttempt(null);
    if (isBankMethod(method)) return setScreen({ name: 'bank', method });
    setScreen({ name: method === 'cards' ? 'card' : method });
    void begin(method).then((a) => {
      // While the PayNow QR is on screen, watch for the customer paying it.
      if (a?.action.type === 'qr') setPolling(a.paymentId);
    });
  };

  const backToMethods = () => {
    setError(null);
    setPolling(null);
    setScreen({ name: 'methods' });
  };

  /** Test processor: play the processing screen while Payvo records the outcome. */
  const simulating = useRef<string | null>(null);
  const simulate = async (a: Attempt, outcome: SimulateOutcome) => {
    // The 3-D Secure code auto-submits; a click on the button too must not report twice.
    if (simulating.current === a.paymentId) return;
    simulating.current = a.paymentId;
    setScreen({ name: 'processing' });
    const [r] = await Promise.all([
      checkoutApi.simulate(id, a.paymentId, outcome),
      sleep(SIMULATED_PROCESSING_MS),
    ]);
    if (!r.ok) {
      simulating.current = null;
      return onApiError(r.error);
    }
    apply(r.data);
  };

  /** Vendor flows: wait on the processing screen while syncing with the vendor. */
  const awaitVendor = (paymentId: string) => {
    setBusy(false);
    setScreen({ name: 'processing' });
    setPolling(paymentId);
  };

  const razorpay = async (a: Attempt) => {
    if (a.action.type !== 'razorpay') return;
    setBusy(true);
    try {
      await openRazorpay(
        a.action,
        { merchantName: session.merchant.name, reference: session.reference },
        { onPaid: () => awaitVendor(a.paymentId), onDismiss: () => setBusy(false) },
      );
    } catch {
      setBusy(false);
      setError('The payment window could not be opened. Check your connection and try again.');
    }
  };

  const stripeConfirm = async (confirm: () => Promise<{ error?: { message?: string } }>) => {
    if (!attempt) return;
    setBusy(true);
    setError(null);
    try {
      const r = await confirm();
      if (r.error) {
        setBusy(false);
        setError(r.error.message ?? 'Your card was declined. Try another card or payment method.');
      } else awaitVendor(attempt.paymentId);
    } catch {
      setBusy(false);
      setError('The card payment could not be completed. Please try again.');
    }
  };

  const continueToBank = async (
    method: BankMethod,
    bank: { id: string; name: string },
    resumeKey?: string,
  ) => {
    setBusy(true);
    const a = await begin(method, bank, resumeKey);
    if (!a) return setBusy(false);
    switch (a.action.type) {
      case 'redirect':
        setToast(`Redirecting to ${bank.name}...`);
        window.location.assign(a.action.url);
        return;
      case 'razorpay':
        return razorpay(a);
      case 'simulator':
        setToast(`Redirecting to ${bank.name}...`);
        await sleep(SIMULATED_REDIRECT_MS);
        return simulate(a, { outcome: 'succeed' });
      default:
        setBusy(false);
        setError('This bank is unavailable right now. Please choose another.');
    }
  };

  /** The customer is done: hand back to the SDK that opened the page, else go to the merchant's URL. */
  const leave = (signal: CheckoutSdkSignal, url: string) => {
    if (sdk.current && signalSdk(sdk.current, id, signal)) return;
    window.location.assign(url);
  };

  // In an app, a payment that went through hands back by itself after a moment.
  const leaveAfterSuccess = useEffectEvent(() => leave('completed', session.successUrl));
  useEffect(() => {
    if (screen.name !== 'success' || !sdk.current) return;
    const timer = setTimeout(leaveAfterSuccess, SDK_SUCCESS_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [screen.name]);

  /** The held payment was approved: carry on with the same attempt. */
  const resumeHeld = (paymentId: string) => {
    const held = loadHeld(id, paymentId);
    sessionStorage.removeItem(heldKey(id));
    if (!held) {
      // Nothing to resume from (another tab or browser): follow the payment from here.
      return awaitVendor(paymentId);
    }
    if (isBankMethod(held.method) && held.bank) {
      setScreen({ name: 'bank', method: held.method });
      return void continueToBank(held.method, held.bank, held.attemptKey);
    }
    attemptKeys.current[held.method] = held.attemptKey;
    pick(held.method);
  };

  // ── effects ──

  // Follow the awaited payment with the vendor until it settles (the API throttles vendor calls).
  useEffect(() => {
    if (!polling) return;
    let active = true;
    const tick = async () => {
      const r = await checkoutApi.sync(id, polling);
      if (active && r.ok) apply(r.data);
    };
    void tick();
    const timer = setInterval(() => void tick(), POLL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [id, polling, apply]);

  // While a risk rule holds the payment, wait for staff to approve or decline it.
  const heldPaymentId = screen.name === 'review' ? session.payment?.id : undefined;
  const onApproved = useEffectEvent(resumeHeld);
  useEffect(() => {
    if (!heldPaymentId) return;
    let active = true;
    const timer = setInterval(() => {
      void checkoutApi.sync(id, heldPaymentId).then((r) => {
        if (!active || !r.ok || apply(r.data)) return;
        if (r.data.payment?.status !== 'in_review') onApproved(heldPaymentId);
      });
    }, POLL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [id, heldPaymentId, apply]);

  useEffect(() => {
    setWaitingLong(false);
    if (screen.name !== 'processing') return;
    const timer = setTimeout(() => setWaitingLong(true), WAITING_LONG_MS);
    return () => clearTimeout(timer);
  }, [screen.name]);

  // Session expiry while the customer is still choosing.
  const secondsLeft = useSecondsUntil(Date.parse(session.expiresAt));
  const expiryChecked = useRef(false);
  useEffect(() => {
    if (
      secondsLeft > 0 ||
      session.status !== 'open' ||
      screen.name === 'processing' ||
      expiryChecked.current
    )
      return;
    expiryChecked.current = true;
    void refresh();
  }, [secondsLeft, session.status, screen.name, refresh]);

  // ── render ──

  const money = formatMoney(session.amount, session.currency);
  const actionFor = (method: CheckoutMethod) =>
    attempt?.method === method ? attempt.action : null;
  const footer = footerFor(screen, session, money, attempt !== null);
  const closable =
    screen.name !== 'processing' && screen.name !== 'review' && screen.name !== 'success';

  return (
    <Sheet>
      {session.mode === 'test' && (
        <div className="co-test" data-testid="test-mode">
          <strong>Test mode</strong> No real money will move.
        </div>
      )}
      <CheckoutHeader
        session={session}
        onClose={closable ? () => leave('canceled', session.cancelUrl) : null}
      />
      <div className="co-body">
        {error && (
          <div className="co-error" role="alert">
            {error}
          </div>
        )}
        {screen.name === 'methods' && <MethodSelect methods={session.methods} onPick={pick} />}
        {screen.name === 'card' && (
          <CardScreen
            action={actionFor('cards')}
            onBack={backToMethods}
            onTestCard={(card) =>
              card.threeDS
                ? setScreen({ name: '3ds', card })
                : attempt && void simulate(attempt, card.outcome)
            }
            onStripeConfirm={(confirm) => void stripeConfirm(confirm)}
          />
        )}
        {screen.name === '3ds' && (
          <ThreeDSScreen
            onBack={() => setScreen({ name: 'card' })}
            onVerified={() => attempt && void simulate(attempt, screen.card.outcome)}
          />
        )}
        {screen.name === 'upi' && (
          <UpiScreen
            action={actionFor('upi')}
            expiresAt={session.expiresAt}
            onBack={backToMethods}
            onTestPay={(vpa) => attempt && void simulate(attempt, upiOutcome(vpa))}
            onVendorPay={() => attempt && void razorpay(attempt)}
          />
        )}
        {screen.name === 'paynow' && (
          <PayNowScreen
            session={session}
            action={actionFor('paynow')}
            onBack={backToMethods}
            onPaid={() =>
              attempt &&
              (attempt.action.type === 'simulator'
                ? void simulate(attempt, { outcome: 'succeed' })
                : awaitVendor(attempt.paymentId))
            }
          />
        )}
        {screen.name === 'bank' && (
          <BankScreen
            key={screen.method}
            method={screen.method}
            onBack={backToMethods}
            onContinue={(bank) => void continueToBank(screen.method, bank)}
          />
        )}
        {screen.name === 'processing' && <ProcessingScreen waitingLong={waitingLong} />}
        {screen.name === 'review' && <ReviewScreen merchant={session.merchant.name} />}
        {screen.name === 'success' && (
          <SuccessScreen session={session} onLeave={() => leave('completed', session.successUrl)} />
        )}
        {screen.name === 'failure' && (
          <FailureScreen
            session={session}
            onRetry={pick}
            onLeave={() => leave('canceled', session.cancelUrl)}
          />
        )}
        {screen.name === 'expired' && (
          <ExpiredScreen session={session} onLeave={() => leave('expired', session.cancelUrl)} />
        )}
      </div>
      {footer && <PayFooter label={footer.label} disabled={footer.disabled} loading={busy} />}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </Sheet>
  );
}

/** Footer button per screen (prototype updateFooter). Null hides the footer. */
function footerFor(
  screen: Screen,
  s: PublicCheckoutView,
  money: string,
  started: boolean,
): { label: string; disabled: boolean } | null {
  const merchant = s.merchant.name;
  switch (screen.name) {
    case 'methods':
      return null;
    case 'card':
      return { label: `Pay ${money} securely`, disabled: !started };
    case '3ds':
      return { label: 'Confirm OTP & Pay', disabled: false };
    case 'upi':
      return { label: `Pay ${money}`, disabled: !started };
    case 'paynow':
      return { label: 'I have completed the payment', disabled: !started };
    case 'bank':
      return { label: 'Continue to Bank', disabled: false };
    case 'processing':
      return { label: 'Processing…', disabled: true };
    case 'review':
      return { label: 'Waiting for approval…', disabled: true };
    case 'success':
      return { label: `Return to ${merchant} →`, disabled: false };
    case 'failure':
    case 'expired':
      return { label: `Return to ${merchant}`, disabled: false };
  }
}
