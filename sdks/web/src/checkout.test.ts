import { describe, expect, it } from 'vitest';
import { PayvoCheckout } from './checkout.js';
import type { Environment, PopupWindow } from './environment.js';

const BASE = 'https://pay.payvo.io';
const SHOP = 'https://shop.example';
const ID = 'cs_Q2xU8mZr4vTn6pLk1sYb';
const PAYMENT = 'pay_7hR2kW9qLm4xTz8cVb1N';

/** A browser with a scriptable popup, message bus, timers and Payvo result endpoint. */
function fakeBrowser(opts: { blockPopups?: boolean; result?: { status: string; paymentId: string | null } } = {}) {
  const listeners = new Set<(e: MessageEvent) => void>();
  const ticks = new Set<() => void>();
  const log: string[] = [];
  const popup: PopupWindow & { closed: boolean; url: string } = {
    closed: false,
    url: '',
    close() {
      this.closed = true;
      log.push('popup closed');
    },
    focus: () => log.push('popup focused'),
    location: {
      replace: (url: string) => {
        popup.url = url;
        log.push(`popup -> ${url}`);
      },
    },
  };
  const env: Environment = {
    origin: SHOP,
    document: null,
    fetch: (async (url: string) => {
      log.push(`fetch ${url}`);
      return Response.json({ object: 'checkout_result', sessionId: ID, ...(opts.result ?? { status: 'completed', paymentId: PAYMENT }) });
    }) as typeof fetch,
    openPopup(url) {
      log.push(`open ${url}`);
      return opts.blockPopups ? null : popup;
    },
    redirect: (url) => log.push(`redirect ${url}`),
    onMessage(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    every(_ms, fn) {
      ticks.add(fn);
      return () => ticks.delete(fn);
    },
  };
  const settle = () => new Promise((r) => setTimeout(r, 0));
  return {
    env,
    popup,
    log,
    settle,
    /** A message event, as the browser would dispatch it. */
    post: (data: unknown, from: { origin?: string; source?: unknown } = {}) => {
      const event = { data, origin: from.origin ?? BASE, source: from.source ?? popup } as MessageEvent;
      for (const fn of [...listeners]) fn(event);
    },
    tick: () => [...ticks].forEach((fn) => fn()),
    listening: () => listeners.size + ticks.size,
  };
}

const signal = (overrides: object = {}) => ({ source: 'payvo-checkout', version: 1, sessionId: ID, signal: 'completed', ...overrides });

describe('PayvoCheckout (web)', () => {
  it('opens the window during the click, loads checkout when the session arrives, and resolves from Payvo', async () => {
    const b = fakeBrowser();
    let giveSession!: (id: string) => void;
    const session = new Promise<string>((r) => (giveSession = r));

    const result = new PayvoCheckout({ overlay: false }, () => b.env).open(session);
    expect(b.log).toEqual([`open ${BASE}/sdk/start`]); // synchronously, before any await

    giveSession(ID);
    await b.settle();
    expect(b.popup.url).toBe(`${BASE}/c/${ID}?payvo_sdk=web&payvo_origin=https%3A%2F%2Fshop.example`);

    b.post(signal());
    expect(await result).toEqual({ status: 'completed', sessionId: ID, paymentId: PAYMENT });
    expect(b.popup.closed).toBe(true);
    expect(b.log.at(-1)).toBe(`fetch ${BASE}/sdk/v1/sessions/${ID}`);
    expect(b.listening()).toBe(0);
  });

  it('ignores messages from other origins, other windows, other sessions or of the wrong shape', async () => {
    const b = fakeBrowser();
    let settled = false;
    const result = new PayvoCheckout({ overlay: false }, () => b.env).open(ID).then((r) => ((settled = true), r));
    await b.settle();

    b.post(signal(), { origin: 'https://evil.example' });
    b.post(signal(), { source: {} });
    b.post(signal({ sessionId: 'cs_abcdefghij-_KLMNOPQR' }));
    b.post(signal({ source: 'someone-else' }));
    b.post(signal({ signal: 'paid' }));
    b.post('completed');
    await b.settle();
    expect(settled).toBe(false);

    b.post(signal({ signal: 'canceled' }));
    expect((await result).status).toBe('completed'); // Payvo's answer, whatever the page said
  });

  it('reads the outcome when the customer closes the window', async () => {
    const b = fakeBrowser({ result: { status: 'open', paymentId: null } });
    const result = new PayvoCheckout({ overlay: false }, () => b.env).open(ID);
    await b.settle();
    b.popup.closed = true;
    b.tick();
    expect(await result).toEqual({ status: 'canceled', sessionId: ID });
  });

  it('close() ends it from the app', async () => {
    const b = fakeBrowser({ result: { status: 'processing', paymentId: PAYMENT } });
    const checkout = new PayvoCheckout({ overlay: false }, () => b.env);
    const result = checkout.open(ID);
    await b.settle();
    expect(checkout.isOpen).toBe(true);
    checkout.close();
    expect(await result).toEqual({ status: 'processing', sessionId: ID, paymentId: PAYMENT });
    expect(checkout.isOpen).toBe(false);
  });

  it('allows one checkout at a time', async () => {
    const b = fakeBrowser();
    const checkout = new PayvoCheckout({ overlay: false }, () => b.env);
    const first = checkout.open(ID);
    expect(await checkout.open(ID)).toMatchObject({ status: 'failed', error: { code: 'already_open' } });
    await b.settle();
    b.post(signal());
    expect((await first).status).toBe('completed');
  });

  it('refuses bad session ids and configuration before loading anything', async () => {
    const b = fakeBrowser();
    expect(await new PayvoCheckout({ overlay: false }, () => b.env).open('../../evil')).toMatchObject({ status: 'failed', error: { code: 'invalid_session_id' } });
    expect(b.popup.closed).toBe(true);
    expect(b.popup.url).toBe('');

    const insecure = new PayvoCheckout({ checkoutUrl: 'http://pay.payvo.io' }, () => b.env);
    expect(await insecure.open(ID)).toMatchObject({ status: 'failed', error: { code: 'invalid_configuration' } });
  });

  it("closes the window when the merchant's session request fails", async () => {
    const b = fakeBrowser();
    const result = await new PayvoCheckout({ overlay: false }, () => b.env).open(() => Promise.reject(new Error('Server said no')));
    expect(result).toEqual({ status: 'failed', sessionId: null, error: { code: 'session_unavailable', message: 'Server said no' } });
    expect(b.popup.closed).toBe(true);
  });

  it('falls back to a redirect when the browser blocks the window, or fails if asked to', async () => {
    const b = fakeBrowser({ blockPopups: true });
    void new PayvoCheckout({ overlay: false }, () => b.env).open(ID);
    await b.settle();
    expect(b.log).toContain(`redirect ${BASE}/c/${ID}`);

    const strict = fakeBrowser({ blockPopups: true });
    const result = await new PayvoCheckout({ overlay: false, popupBlocked: 'fail' }, () => strict.env).open(ID);
    expect(result).toMatchObject({ status: 'failed', sessionId: ID, error: { code: 'popup_blocked' } });
  });
});
