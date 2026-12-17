import type { Lang } from './highlight';

/** Install and use snippets for each client SDK (docs.payvo.io/sdks). */
export interface SdkGuide {
  id: string;
  name: string;
  install: { code: string; lang: Lang; title: string }[];
  usage: { code: string; lang: Lang; title: string };
}

export const SDK_GUIDES: SdkGuide[] = [
  {
    id: 'web',
    name: 'Web',
    install: [
      { title: 'npm', lang: 'bash', code: 'npm install @payvo/checkout-js' },
      {
        title: 'Script tag',
        lang: 'html',
        code: '<!-- Pin the version; window.Payvo.PayvoCheckout -->\n<script src="https://cdn.jsdelivr.net/npm/@payvo/checkout-js@1.0.0/dist/payvo-checkout.global.js"></script>',
      },
    ],
    usage: {
      title: 'checkout.ts',
      lang: 'ts',
      code: `import { PayvoCheckout } from '@payvo/checkout-js';

const checkout = new PayvoCheckout();

payButton.addEventListener('click', async () => {
  // Call open() straight from the click, so the browser allows the payment window.
  // Pass the promise of your server's session id; the window shows a spinner meanwhile.
  const result = await checkout.open(fetch('/api/checkout-session', { method: 'POST' }).then((r) => r.text()));

  switch (result.status) {
    case 'completed': location.assign('/orders/thanks'); break;
    case 'processing': showConfirmingSoon(); break;
    case 'canceled':
    case 'expired': break;
    case 'failed': showError(result.error.message); break;
  }
});`,
    },
  },
  {
    id: 'android',
    name: 'Android',
    install: [{ title: 'build.gradle.kts', lang: 'kotlin', code: 'dependencies {\n    implementation("io.payvo:checkout-android:1.0.0")\n}' }],
    usage: {
      title: 'CartActivity.kt',
      lang: 'kotlin',
      code: `class CartActivity : ComponentActivity() {
    private val checkout = registerForActivityResult(PayvoCheckoutContract()) { result ->
        when (result) {
            is CheckoutResult.Completed -> showThanks()
            is CheckoutResult.Processing -> showConfirmingSoon()
            is CheckoutResult.Canceled, is CheckoutResult.Expired -> Unit
            is CheckoutResult.Failed -> showError(result.error.message)
        }
    }

    private fun pay() = lifecycleScope.launch {
        val sessionId = api.createCheckoutSession() // your server, with your secret key
        checkout.launch(CheckoutRequest(sessionId))
    }
}`,
    },
  },
  {
    id: 'ios',
    name: 'iOS',
    install: [
      { title: 'Swift Package Manager', lang: 'swift', code: '.package(url: "https://github.com/payvo/payvo-checkout-ios.git", from: "1.0.0")' },
      { title: 'CocoaPods', lang: 'bash', code: "pod 'PayvoCheckout', '~> 1.0'" },
    ],
    usage: {
      title: 'CartViewController.swift',
      lang: 'swift',
      code: `import PayvoCheckout

final class CartViewController: UIViewController {
    private let checkout = PayvoCheckout()

    @objc private func pay() {
        Task {
            let sessionId = try await api.createCheckoutSession() // your server, with your secret key
            switch await checkout.present(sessionId: sessionId, from: self) {
            case .completed: showThanks()
            case .processing: showConfirmingSoon()
            case .canceled, .expired: break
            case .failed(_, let error): showError(error.message)
            }
        }
    }
}

// SwiftUI
Button("Pay") { Task { sessionId = try await api.createCheckoutSession() } }
    .payvoCheckout(sessionId: $sessionId) { result in handle(result) }`,
    },
  },
  {
    id: 'react-native',
    name: 'React Native',
    install: [{ title: 'npm', lang: 'bash', code: 'npm install @payvo/react-native-checkout\ncd ios && pod install' }],
    usage: {
      title: 'PayButton.tsx',
      lang: 'tsx',
      code: `import { usePayvoCheckout } from '@payvo/react-native-checkout';

export function PayButton({ orderId }: { orderId: string }) {
  const { open, isOpen } = usePayvoCheckout();

  const pay = async () => {
    const sessionId = await api.createCheckoutSession(orderId); // your server, with your secret key
    const result = await open(sessionId);
    if (result.status === 'completed') navigation.navigate('Thanks');
    else if (result.status === 'failed') Alert.alert('Payment', result.error.message);
  };

  return <Button title="Pay" disabled={isOpen} onPress={pay} />;
}`,
    },
  },
  {
    id: 'flutter',
    name: 'Flutter',
    install: [{ title: 'Terminal', lang: 'bash', code: 'flutter pub add payvo_checkout' }],
    usage: {
      title: 'cart_page.dart',
      lang: 'dart',
      code: `import 'package:payvo_checkout/payvo_checkout.dart';

Future<void> pay() async {
  final sessionId = await api.createCheckoutSession(); // your server, with your secret key
  final result = await const PayvoCheckout().open(sessionId);
  switch (result) {
    case CheckoutCompleted(): showThanks();
    case CheckoutProcessing(): showConfirmingSoon();
    case CheckoutCanceled() || CheckoutExpired(): break;
    case CheckoutFailed(:final error): showError(error.message);
  }
}`,
    },
  },
];
