import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:payvo_checkout/payvo_checkout.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;

  void answer(Object? Function(MethodCall call) handler) {
    messenger.setMockMethodCallHandler(PayvoCheckout.channel, (call) async => handler(call));
  }

  tearDown(() => messenger.setMockMethodCallHandler(PayvoCheckout.channel, null));

  test('passes the session and checkout URL to the native SDK and reads its result', () async {
    MethodCall? seen;
    answer((call) {
      seen = call;
      return {'status': 'completed', 'sessionId': 'cs_1', 'paymentId': 'pay_1'};
    });

    final result = await const PayvoCheckout(checkoutUrl: 'http://10.0.2.2:3003').open('cs_1');

    expect(result, const CheckoutCompleted('cs_1', 'pay_1'));
    expect(seen?.method, 'open');
    expect(seen?.arguments, {'sessionId': 'cs_1', 'checkoutUrl': 'http://10.0.2.2:3003'});
  });

  test('reads every status the native SDKs send', () {
    expect(CheckoutResult.fromWire({'status': 'processing', 'sessionId': 'cs_1', 'paymentId': 'pay_1'}), const CheckoutProcessing('cs_1', 'pay_1'));
    expect(CheckoutResult.fromWire({'status': 'canceled', 'sessionId': 'cs_1'}), const CheckoutCanceled('cs_1'));
    expect(CheckoutResult.fromWire({'status': 'expired', 'sessionId': 'cs_1', 'paymentId': null}), const CheckoutExpired('cs_1'));
    expect(
      CheckoutResult.fromWire({'status': 'failed', 'sessionId': null, 'errorCode': 'network_error', 'errorMessage': 'Offline'}),
      const CheckoutFailed(null, CheckoutError(CheckoutErrorCode.networkError, 'Offline')),
    );
  });

  test('turns anything malformed into a failure, never a success', () {
    for (final wire in <Map<Object?, Object?>?>[
      null,
      {},
      {'status': 'completed', 'sessionId': 'cs_1'},
      {'status': 'paid', 'sessionId': 'cs_1', 'paymentId': 'pay_1'},
      {'status': 'canceled'},
    ]) {
      final result = CheckoutResult.fromWire(wire);
      expect(result, isA<CheckoutFailed>());
      expect((result as CheckoutFailed).error.code, CheckoutErrorCode.unexpectedResponse);
    }
    expect(CheckoutErrorCode.fromWire('made_up'), CheckoutErrorCode.unexpectedResponse);
  });

  test('a native error is a failure, not an exception', () async {
    messenger.setMockMethodCallHandler(PayvoCheckout.channel, (call) async => throw PlatformException(code: 'no_activity', message: 'No screen'));
    final result = await const PayvoCheckout().open('cs_1');
    expect(result, const CheckoutFailed(null, CheckoutError(CheckoutErrorCode.unexpectedResponse, 'No screen')));
  });
}
