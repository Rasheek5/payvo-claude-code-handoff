import 'package:flutter/foundation.dart';

/// How a checkout ended, as Payvo reports it (sdks/PROTOCOL.md).
///
/// For your UI only: fulfil orders from the `payment.succeeded` webhook or your server, never
/// from the app.
@immutable
sealed class CheckoutResult {
  /// For the subclasses.
  const CheckoutResult();

  /// The checkout session. Null only when the SDK refused before knowing a valid one.
  String? get sessionId;

  /// Reads the native SDKs' result map. Anything malformed is [CheckoutFailed], never a guess.
  factory CheckoutResult.fromWire(Map<Object?, Object?>? wire) {
    String? str(String key) => switch (wire?[key]) {
          final String value when value.isNotEmpty => value,
          _ => null,
        };
    final sessionId = str('sessionId');
    final paymentId = str('paymentId');
    final malformed = CheckoutFailed(
      sessionId,
      const CheckoutError(CheckoutErrorCode.unexpectedResponse, 'The Payvo SDK returned an unexpected result.'),
    );
    return switch ((str('status'), sessionId, paymentId)) {
      ('completed', final String id, final String payment) => CheckoutCompleted(id, payment),
      ('processing', final String id, final String payment) => CheckoutProcessing(id, payment),
      ('canceled', final String id, _) => CheckoutCanceled(id),
      ('expired', final String id, _) => CheckoutExpired(id),
      ('failed', _, _) => CheckoutFailed(
          sessionId,
          CheckoutError(CheckoutErrorCode.fromWire(str('errorCode')), str('errorMessage') ?? 'Checkout failed.'),
        ),
      _ => malformed,
    };
  }
}

/// Paid.
final class CheckoutCompleted extends CheckoutResult {
  /// Creates the result.
  const CheckoutCompleted(this.sessionId, this.paymentId);

  @override
  final String sessionId;

  /// The payment that paid the session (`pay_…`).
  final String paymentId;

  @override
  bool operator ==(Object other) => other is CheckoutCompleted && other.sessionId == sessionId && other.paymentId == paymentId;

  @override
  int get hashCode => Object.hash('completed', sessionId, paymentId);

  @override
  String toString() => 'CheckoutCompleted($sessionId, $paymentId)';
}

/// Paid or paying, not confirmed yet (bank transfer, QR, review). It may still succeed: wait for the webhook.
final class CheckoutProcessing extends CheckoutResult {
  /// Creates the result.
  const CheckoutProcessing(this.sessionId, this.paymentId);

  @override
  final String sessionId;

  /// The payment underway (`pay_…`).
  final String paymentId;

  @override
  bool operator ==(Object other) => other is CheckoutProcessing && other.sessionId == sessionId && other.paymentId == paymentId;

  @override
  int get hashCode => Object.hash('processing', sessionId, paymentId);

  @override
  String toString() => 'CheckoutProcessing($sessionId, $paymentId)';
}

/// The customer left without paying.
final class CheckoutCanceled extends CheckoutResult {
  /// Creates the result.
  const CheckoutCanceled(this.sessionId);

  @override
  final String sessionId;

  @override
  bool operator ==(Object other) => other is CheckoutCanceled && other.sessionId == sessionId;

  @override
  int get hashCode => Object.hash('canceled', sessionId);

  @override
  String toString() => 'CheckoutCanceled($sessionId)';
}

/// The session ran out before it was paid. Create a new one to try again.
final class CheckoutExpired extends CheckoutResult {
  /// Creates the result.
  const CheckoutExpired(this.sessionId);

  @override
  final String sessionId;

  @override
  bool operator ==(Object other) => other is CheckoutExpired && other.sessionId == sessionId;

  @override
  int get hashCode => Object.hash('expired', sessionId);

  @override
  String toString() => 'CheckoutExpired($sessionId)';
}

/// The SDK couldn't tell. The payment may still have gone through: check from your server.
final class CheckoutFailed extends CheckoutResult {
  /// Creates the result.
  const CheckoutFailed(this.sessionId, this.error);

  @override
  final String? sessionId;

  /// What went wrong.
  final CheckoutError error;

  @override
  bool operator ==(Object other) => other is CheckoutFailed && other.sessionId == sessionId && other.error == error;

  @override
  int get hashCode => Object.hash('failed', sessionId, error);

  @override
  String toString() => 'CheckoutFailed($sessionId, $error)';
}

/// Why the SDK couldn't report an outcome.
@immutable
final class CheckoutError {
  /// Creates the error.
  const CheckoutError(this.code, this.message);

  /// A stable code: match on this.
  final CheckoutErrorCode code;

  /// A readable explanation. May change between versions.
  final String message;

  @override
  bool operator ==(Object other) => other is CheckoutError && other.code == code && other.message == message;

  @override
  int get hashCode => Object.hash(code, message);

  @override
  String toString() => 'CheckoutError(${code.wire}: $message)';
}

/// The error codes of sdks/PROTOCOL.md.
enum CheckoutErrorCode {
  /// Not a checkout session id (`cs_…`).
  invalidSessionId('invalid_session_id'),

  /// The checkout URL isn't an https origin (or a development host).
  invalidConfiguration('invalid_configuration'),

  /// Payvo has no such session.
  sessionNotFound('session_not_found'),

  /// Payvo couldn't be reached to confirm the result.
  networkError('network_error'),

  /// Payvo or the native SDK answered something unexpected.
  unexpectedResponse('unexpected_response'),

  /// Another checkout is already open.
  alreadyOpen('already_open');

  const CheckoutErrorCode(this.wire);

  /// The code as the native SDKs and PROTOCOL.md spell it.
  final String wire;

  /// The code for [wire]; unknown codes read as [unexpectedResponse].
  static CheckoutErrorCode fromWire(String? wire) =>
      values.firstWhere((code) => code.wire == wire, orElse: () => unexpectedResponse);
}
