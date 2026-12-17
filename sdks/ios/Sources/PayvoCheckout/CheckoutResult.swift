import Foundation

/// How a checkout ended, as Payvo reports it (sdks/PROTOCOL.md). For your UI only: fulfil orders
/// from the `payment.succeeded` webhook or your server, never from the app.
public enum CheckoutResult: Sendable, Equatable {
    /// Paid.
    case completed(sessionId: String, paymentId: String)
    /// Paid or paying, not confirmed yet (bank transfer, QR, review). It may still succeed: wait for the webhook.
    case processing(sessionId: String, paymentId: String)
    /// The customer left without paying.
    case canceled(sessionId: String)
    /// The session ran out before it was paid. Create a new one to try again.
    case expired(sessionId: String)
    /// The SDK couldn't tell. The payment may still have gone through: check from your server.
    case failed(sessionId: String?, error: CheckoutError)

    public var sessionId: String? {
        switch self {
        case let .completed(id, _), let .processing(id, _), let .canceled(id), let .expired(id): id
        case let .failed(id, _): id
        }
    }

    /// The wire form Payvo's React Native and Flutter plugins pass to JavaScript and Dart.
    public var dictionary: [String: String] {
        var wire: [String: String] = [:]
        switch self {
        case let .completed(id, payment): wire = ["status": "completed", "sessionId": id, "paymentId": payment]
        case let .processing(id, payment): wire = ["status": "processing", "sessionId": id, "paymentId": payment]
        case let .canceled(id): wire = ["status": "canceled", "sessionId": id]
        case let .expired(id): wire = ["status": "expired", "sessionId": id]
        case let .failed(id, error):
            wire = ["status": "failed", "errorCode": error.code.rawValue, "errorMessage": error.message]
            wire["sessionId"] = id
        }
        return wire
    }
}

public struct CheckoutError: Error, Sendable, Equatable {
    public enum Code: String, Sendable, CaseIterable {
        case invalidSessionId = "invalid_session_id"
        case invalidConfiguration = "invalid_configuration"
        case sessionNotFound = "session_not_found"
        case networkError = "network_error"
        case unexpectedResponse = "unexpected_response"
        case alreadyOpen = "already_open"
    }

    public let code: Code
    public let message: String

    public init(_ code: Code, _ message: String) {
        self.code = code
        self.message = message
    }
}
