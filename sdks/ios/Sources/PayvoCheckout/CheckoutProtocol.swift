import Foundation

/// The checkout SDK protocol, v1 (sdks/PROTOCOL.md). Foundation only, so `swift test` runs it on
/// a Mac against sdks/protocol/vectors.json, the cases every Payvo SDK runs.
enum CheckoutProtocol {
    enum Decision: String { case allow, done, external, block }

    private static let donePath = "/sdk/done"
    private static let devHosts: Set<String> = ["localhost", "127.0.0.1", "10.0.2.2"]
    /// Schemes UPI apps answer to: handed to the OS so the customer can pay in their app.
    private static let externalSchemes: Set<String> = ["upi", "intent", "tez", "phonepe", "paytmmp", "credpay"]

    static func isSessionId(_ value: String) -> Bool {
        value.range(of: "^cs_[A-Za-z0-9_-]{20}$", options: .regularExpression) != nil
    }

    /// The checkout origin, or nil if it isn't one Payvo allows.
    static func normalizeBase(_ input: String) -> String? {
        guard !input.contains("?"), !input.contains("#"),
              let url = URLComponents(string: input),
              let scheme = url.scheme?.lowercased(), let host = url.host?.lowercased(), !host.isEmpty
        else { return nil }
        let secure = scheme == "https" || (scheme == "http" && devHosts.contains(host))
        let originOnly = (url.path.isEmpty || url.path == "/") && url.user == nil && url.password == nil
        guard secure, originOnly else { return nil }
        return origin(scheme: scheme, host: host, port: url.port)
    }

    static func checkoutURL(base: String, sessionId: String, platform: String) -> URL {
        var url = URLComponents(string: "\(base)/c/\(sessionId)")!
        url.queryItems = [URLQueryItem(name: "payvo_sdk", value: platform)]
        return url.url!
    }

    static func resultURL(base: String, sessionId: String) -> URL {
        URL(string: "\(base)/sdk/v1/sessions/\(sessionId)")!
    }

    /// What the web view may do with a main-frame navigation.
    static func decide(base: String, url: String) -> Decision {
        if url == "about:blank" { return .allow }
        guard !url.contains(" "), let parts = URLComponents(string: url), let scheme = parts.scheme?.lowercased() else { return .block }
        if externalSchemes.contains(scheme) { return .external }
        guard scheme == "https" || scheme == "http", let host = parts.host?.lowercased() else { return .block }
        let sameOrigin = origin(scheme: scheme, host: host, port: parts.port) == base
        if sameOrigin && parts.path == donePath { return .done }
        if scheme == "https" { return .allow }
        // http only on the development checkout itself.
        return sameOrigin ? .allow : .block
    }

    /// Card fields and 3-D Secure frames: https or about: only.
    static func allowSubframe(_ url: String) -> Bool {
        url.hasPrefix("https://") || url.hasPrefix("about:")
    }

    /// Payvo's answer as the app's result. Anything unexpected is a failure, never a guess.
    static func result(sessionId: String, body: Any?) -> CheckoutResult {
        let unexpected = CheckoutResult.failed(sessionId: sessionId, error: CheckoutError(.unexpectedResponse, "Payvo returned an unexpected response."))
        guard let body = body as? [String: Any], body["sessionId"] as? String == sessionId else { return unexpected }
        let paymentId = (body["paymentId"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        switch body["status"] as? String {
        case "completed": return paymentId.map { .completed(sessionId: sessionId, paymentId: $0) } ?? unexpected
        case "processing": return paymentId.map { .processing(sessionId: sessionId, paymentId: $0) } ?? unexpected
        case "open": return .canceled(sessionId: sessionId)
        case "expired": return .expired(sessionId: sessionId)
        default: return unexpected
        }
    }

    private static func origin(scheme: String, host: String, port: Int?) -> String {
        let defaultPort = scheme == "https" ? 443 : 80
        guard let port, port != defaultPort else { return "\(scheme)://\(host)" }
        return "\(scheme)://\(host):\(port)"
    }
}
