import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

import 'checkout_result.dart';

/// Opens Payvo's hosted checkout in the native Payvo SDK and returns how it ended.
///
/// Your server creates the checkout session with its secret key and gives the app only its id
/// (`cs_…`); the app never holds an API key.
///
/// ```dart
/// final result = await PayvoCheckout().open(await api.createCheckoutSession());
/// switch (result) {
///   case CheckoutCompleted(): showThanks();
///   case CheckoutProcessing(): showConfirmingSoon();
///   case CheckoutCanceled() || CheckoutExpired(): break;
///   case CheckoutFailed(:final error): showError(error.message);
/// }
/// ```
class PayvoCheckout {
  /// Creates a checkout launcher. [checkoutUrl] defaults to Payvo's production checkout; use
  /// `http://10.0.2.2:<port>` (Android emulator) or `http://localhost:<port>` for development.
  const PayvoCheckout({this.checkoutUrl = defaultCheckoutUrl});

  /// Payvo's production checkout.
  static const defaultCheckoutUrl = 'https://pay.payvo.io';

  /// The channel to the native SDKs.
  @visibleForTesting
  static const channel = MethodChannel('io.payvo/checkout');

  /// The hosted checkout origin.
  final String checkoutUrl;

  /// Opens checkout and completes once, when the customer is done.
  Future<CheckoutResult> open(String sessionId) async {
    try {
      final wire = await channel.invokeMapMethod<Object?, Object?>('open', <String, Object?>{
        'sessionId': sessionId,
        'checkoutUrl': checkoutUrl,
      });
      return CheckoutResult.fromWire(wire);
    } on PlatformException catch (e) {
      // Only bridge-level problems land here (e.g. no screen to present on).
      return CheckoutFailed(null, CheckoutError(CheckoutErrorCode.unexpectedResponse, e.message ?? 'Checkout could not be opened.'));
    } on MissingPluginException {
      throw StateError('payvo_checkout is not registered: stop the app and rebuild it (a hot restart is not enough).');
    }
  }
}
