import Flutter
import UIKit

/// Dart's door to the Payvo iOS SDK (compiled into this pod from sdks/ios). Everything that
/// matters for security happens in the SDK; this only presents it and passes the result back.
public final class PayvoCheckoutPlugin: NSObject, FlutterPlugin {
    public static func register(with registrar: FlutterPluginRegistrar) {
        let channel = FlutterMethodChannel(name: "io.payvo/checkout", binaryMessenger: registrar.messenger())
        registrar.addMethodCallDelegate(PayvoCheckoutPlugin(), channel: channel)
    }

    /// One checkout object per checkout URL, so its one-at-a-time guard holds across calls.
    @MainActor private var checkouts: [String: PayvoCheckout] = [:]

    public func handle(_ call: FlutterMethodCall, result: @escaping FlutterResult) {
        guard call.method == "open" else { return result(FlutterMethodNotImplemented) }
        let arguments = call.arguments as? [String: Any]
        let sessionId = arguments?["sessionId"] as? String ?? ""
        let checkoutURL = arguments?["checkoutUrl"] as? String ?? PayvoConfiguration.defaultCheckoutURL

        Task { @MainActor in
            guard let presenter = Self.topViewController() else {
                return result(FlutterError(code: "no_view_controller", message: "There is no screen to show checkout on.", details: nil))
            }
            checkout(for: checkoutURL).present(sessionId: sessionId, from: presenter) { result($0.dictionary) }
        }
    }

    @MainActor private func checkout(for url: String) -> PayvoCheckout {
        if let existing = checkouts[url] { return existing }
        let checkout = PayvoCheckout(configuration: PayvoConfiguration(checkoutURL: url, integration: .flutter))
        checkouts[url] = checkout
        return checkout
    }

    @MainActor private static func topViewController() -> UIViewController? {
        let window = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap(\.windows)
            .first { $0.isKeyWindow }
        var top = window?.rootViewController
        while let presented = top?.presentedViewController { top = presented }
        return top
    }
}
