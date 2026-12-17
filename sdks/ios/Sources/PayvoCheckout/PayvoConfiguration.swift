import Foundation

/// SDK settings. The defaults are right for production.
public struct PayvoConfiguration: Sendable, Equatable {
    public static let defaultCheckoutURL = "https://pay.payvo.io"

    /// The hosted checkout origin. `https` only, except `http://localhost:<port>` for development.
    public var checkoutURL: String

    /// Which SDK the customer is in, for Payvo's diagnostics. Payvo's plugins set their own.
    public var integration: Integration

    public enum Integration: String, Sendable {
        case native = "ios"
        case reactNative = "react-native"
        case flutter
    }

    public init(checkoutURL: String = PayvoConfiguration.defaultCheckoutURL, integration: Integration = .native) {
        self.checkoutURL = checkoutURL
        self.integration = integration
    }
}

/// The SDK's version, as sent to Payvo in the web view's user agent.
public let payvoCheckoutSDKVersion = "1.0.0"
