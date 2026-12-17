import Foundation

/// Reads the outcome from Payvo: 3 tries on network errors and 5xx, 10 s each (sdks/PROTOCOL.md).
/// Ephemeral session: no cookies, no cache, nothing written to disk.
struct ResultClient: Sendable {
    private static let retryDelaysNs: [UInt64] = [500_000_000, 1_000_000_000]

    private let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 10
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.httpShouldSetCookies = false
        config.urlCache = nil
        config.httpAdditionalHeaders = ["User-Agent": "PayvoCheckoutiOS/\(payvoCheckoutSDKVersion)", "Accept": "application/json"]
        return URLSession(configuration: config)
    }()

    func fetch(base: String, sessionId: String) async -> CheckoutResult {
        for delay in Self.retryDelaysNs.map(Optional.some) + [nil] {
            if let result = await attempt(base: base, sessionId: sessionId) { return result }
            guard let delay else { break }
            try? await Task.sleep(nanoseconds: delay)
        }
        return .failed(sessionId: sessionId, error: CheckoutError(.networkError, "Couldn't reach Payvo to confirm the result. Check the payment from your server."))
    }

    /// nil means "try again".
    private func attempt(base: String, sessionId: String) async -> CheckoutResult? {
        guard let (data, response) = try? await session.data(from: CheckoutProtocol.resultURL(base: base, sessionId: sessionId)),
              let status = (response as? HTTPURLResponse)?.statusCode
        else { return nil }
        switch status {
        case 404: return .failed(sessionId: sessionId, error: CheckoutError(.sessionNotFound, "This checkout session does not exist."))
        case 200 ..< 300: return CheckoutProtocol.result(sessionId: sessionId, body: try? JSONSerialization.jsonObject(with: data))
        case 500...: return nil
        default: return .failed(sessionId: sessionId, error: CheckoutError(.unexpectedResponse, "Payvo responded \(status)."))
        }
    }
}
