# Payvo client SDKs

Open Payvo's hosted checkout from a website or app and get one callback when the customer is done.
Every SDK follows the same protocol, specified in [PROTOCOL.md](PROTOCOL.md) and pinned by the
shared test vectors in [protocol/vectors.json](protocol/vectors.json).

| SDK | Package | Opens checkout in | Tests |
|---|---|---|---|
| [web](web) | `@payvo/checkout-js` (npm, also a script-tag build) | A payment window (popup), with an overlay on the page | vitest + browser e2e (`e2e/tests/webhooks-payments-checkout.spec.ts`) |
| [android](android) | `io.payvo:checkout-android` (Maven) | A hardened `WebView` activity, via `PayvoCheckoutContract` | JUnit (CI `android-sdk`) |
| [ios](ios) | `PayvoCheckout` (SwiftPM, CocoaPods) | A hardened `WKWebView` sheet; UIKit, async/await and SwiftUI | Swift Testing (CI `ios-sdk`) |
| [react-native](react-native) | `@payvo/react-native-checkout` (npm) | The Android and iOS SDKs, through a native module | vitest |
| [flutter](flutter) | `payvo_checkout` (pub.dev) | The Android and iOS SDKs, through a method channel | flutter test (CI `flutter-sdk`) |

## Design

- **The merchant's server creates the session** with its secret key; apps get only the `cs_…` id.
- **The checkout page only signals** that the customer is done (`/sdk/done` navigation in apps,
  `postMessage` on the web). **The SDK then reads the outcome from Payvo**
  (`GET /sdk/v1/sessions/:id`), so a spoofed signal can't fake a payment.
- **One implementation per platform.** React Native and Flutter are thin bridges over the native
  SDKs, so the web view hardening and navigation policy exist once per OS.
- Results are a closed set: `completed`, `processing` (with `paymentId`), `canceled`, `expired`,
  `failed` (with an error code). Anything unexpected is `failed`, never a success.

## Releasing

- **web**, **react-native**: `pnpm publish` from the package (React Native's `prepack` copies the
  iOS SDK's sources into the pod, so it needs no other pod).
- **android**: publish the `release` publication to Maven Central.
- **ios**: Swift Package Manager needs the package at a repository root: mirror `sdks/ios` to
  `payvo-checkout-ios` and tag it. CocoaPods trunk is read-only, so the React Native and Flutter
  plugins compile the iOS sources themselves (`scripts/vendor-ios.mjs`, `tool/vendor_ios.sh`).
- **flutter**: run `tool/vendor_ios.sh`, then `flutter pub publish`.

Bump the version in every place it's set (each package's manifest and the `SDK_VERSION` constants);
the web SDK's tests check that its constant matches package.json.
