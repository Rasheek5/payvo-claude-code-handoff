# Payvo checkout SDK protocol (v1)

How Payvo's client SDKs (web, Android, iOS, React Native, Flutter) open the hosted checkout and
learn how it ended. Every SDK implements exactly this; `protocol/vectors.json` holds the cases
their tests all run. The server side lives in `packages/schemas/src/checkout-sdk.ts`,
`apps/web-checkout/lib/sdk.ts` and `apps/api/src/checkout/checkout.service.ts` (`sdkResult`).

## Roles

```
 Merchant server ──(secret key)──► Payvo API: POST /v1/checkout/sessions ──► { id: "cs_…" }
        │
        ▼ session id only
 Merchant app ──► SDK ──► hosted checkout (pay.payvo.io/c/cs_…?payvo_sdk=…) in a web view / popup
                   ▲                              │ customer pays, cancels or the session expires
                   │                              ▼
                   └── signal (a hint) ◄── page: navigate to /sdk/done (native) or postMessage (web)
                   │
                   └── GET pay.payvo.io/sdk/v1/sessions/cs_… ──► the outcome, from Payvo
```

1. **Secrets stay on the server.** Apps never hold an API key. The merchant's server creates the
   checkout session; the app receives only its id, an unguessable, single-purpose capability.
2. **The SDK renders Payvo's own page.** Card fields are the card processors' iframes, so card
   numbers never touch the app, the SDK or Payvo (PCI DSS SAQ-A for the merchant).
3. **The outcome comes from Payvo, never from the page.** The page's signal only tells the SDK to
   look now. A bank page, an injected script or a forged URL can at most make the SDK check early.
4. **The app's result is for the UI.** Merchants fulfil orders from the `payment.succeeded`
   webhook or a server-side retrieve, never from a client callback.

## Configuration

| Setting | Rule |
|---|---|
| Checkout base URL | Default `https://pay.payvo.io`. Must be an origin only (no path, query, fragment or credentials). `https` is required, except `http` on `localhost`, `127.0.0.1` and `10.0.2.2` (Android emulator) for development. A trailing `/` is dropped. |
| Session id | Must match `^cs_[A-Za-z0-9_-]{20}$`. Anything else fails with `invalid_session_id` before any page loads. |

## Opening checkout

`<base>/c/<sessionId>?payvo_sdk=<platform>`, where platform is `web`, `android`, `ios`,
`react-native` or `flutter`. The web SDK adds `&payvo_origin=<its page's origin>`.

The page keeps the SDK mode for the browser tab, so it survives a bank or 3-D Secure round trip
that returns to `/c/<id>` without the parameters.

## Signals (page → SDK)

When the customer finishes (success screen, after 1.5 s or on "Return"), cancels (close button,
"Return" on a failure) or the session expires, the page signals instead of redirecting:

- **Native** (Android, iOS, React Native, Flutter): navigates its main frame to
  `<base>/sdk/done?session=<id>&signal=<completed|canceled|expired>`. The SDK stops that navigation
  and finishes. Query parameters are ignored.
- **Web**: `window.opener.postMessage({ source: "payvo-checkout", version: 1, sessionId, signal },
  <payvo_origin>)`. The page only honours `payvo_origin` if it is the origin of the session's
  `successUrl` or `cancelUrl`, so the web SDK must run on one of those origins. The SDK accepts a
  message only if `event.origin` is the checkout base, `event.source` is its popup, and
  `sessionId` matches. Without an opener, the page redirects as usual.

The customer can also close the SDK's screen (back button, close button, swipe down, closing the
popup). That finishes the same way.

## Finishing: reading the outcome

On any finish, the SDK closes its screen and reads
`GET <base>/sdk/v1/sessions/<id>` (no cookies or credentials; `Access-Control-Allow-Origin: *`):

```json
{ "object": "checkout_result", "sessionId": "cs_…", "status": "completed", "paymentId": "pay_…" }
```

| Response `status` | SDK result |
|---|---|
| `completed` (with a `paymentId`) | `completed` |
| `processing` (with a `paymentId`) | `processing`: paid or paying, not yet confirmed. Show "we'll confirm shortly"; wait for the webhook. |
| `open` | `canceled` |
| `expired` | `expired` |
| anything else, or a different `sessionId` | `failed` / `unexpected_response` |

Requests time out after 10 s and are tried 3 times (0.5 s, then 1 s apart) on network errors and
5xx. Then: HTTP 404 → `failed` / `session_not_found`; other failures → `failed` / `network_error`.
`failed` means the SDK doesn't know: the payment may still have gone through, so check from your
server.

## Result (SDK → app)

| Field | |
|---|---|
| `status` | `completed`, `processing`, `canceled`, `expired` or `failed` |
| `sessionId` | Always present. |
| `paymentId` | `completed` and `processing` only. |
| `error` | `failed` only: `{ code, message }`. Codes: `invalid_session_id`, `invalid_configuration`, `session_not_found`, `network_error`, `unexpected_response`, `already_open`, `popup_blocked` (web), `session_unavailable` (web: your session promise rejected). |

Exactly one result per open. The callback runs on the main thread.

## Navigation policy (native web views)

Every main-frame navigation is decided as follows (`protocol/vectors.json` → `navigation`):

| URL | Decision |
|---|---|
| Same origin as the base and path exactly `/sdk/done` | `done`: stop it and finish |
| `https:` | `allow` (bank and 3-D Secure pages are on many domains) |
| `http:` on the base's own origin when the base is `http` (development) | `allow` |
| `about:blank` | `allow` |
| `upi:`, `intent:`, `tez:`, `phonepe:`, `paytmmp:`, `credpay:` | `external`: hand to the OS to open the payment app (UPI) |
| anything else (`http:` elsewhere, `javascript:`, `file:`, `content:`, `data:`, `tel:`, unknown) | `block` |

Sub-frames (card fields, 3-D Secure) may load `https:` and `about:` only.

## Web view hardening (native)

- No JavaScript bridge: the page can't call into the app; the only channel is a navigation the
  SDK intercepts, and the result is re-read from Payvo.
- No file or content access, no mixed content, no geolocation, no form-data saving; Safe
  Browsing / fraudulent-site warnings on.
- Ephemeral storage where the platform allows it (iOS: non-persistent data store).
- Android: screenshots and the recent-apps thumbnail are blocked on the checkout screen
  (`FLAG_SECURE`, on by default); the screen's activity is not exported; `intent:` URLs are
  parsed with their component and selector stripped and `CATEGORY_BROWSABLE` added, so a page
  can't launch the app's own private screens.
- No logging of URLs or session ids.
