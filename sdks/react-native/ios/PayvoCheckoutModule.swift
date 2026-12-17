import Foundation
import React
import UIKit

/// JavaScript's door to the Payvo iOS SDK (compiled into this pod from sdks/ios). Everything that
/// matters for security happens in the SDK; this only presents it and passes the result back.
@objc(PayvoCheckoutModule)
final class PayvoCheckoutModule: NSObject {
    @objc static func requiresMainQueueSetup() -> Bool { false }

    @objc(open:checkoutUrl:resolve:reject:)
    func open(_ sessionId: String, checkoutUrl: String?, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        Task { @MainActor in
            guard let presenter = RCTPresentedViewController() else {
                return reject("no_view_controller", "There is no screen to show checkout on.", nil)
            }
            let configuration = PayvoConfiguration(checkoutURL: checkoutUrl ?? PayvoConfiguration.defaultCheckoutURL, integration: .reactNative)
            PayvoCheckoutModule.shared(configuration).present(sessionId: sessionId, from: presenter) { resolve($0.dictionary) }
        }
    }

    /// One checkout object per configuration, so its one-at-a-time guard holds across calls.
    @MainActor private static var instances: [String: PayvoCheckout] = [:]

    @MainActor private static func shared(_ configuration: PayvoConfiguration) -> PayvoCheckout {
        if let existing = instances[configuration.checkoutURL] { return existing }
        let checkout = PayvoCheckout(configuration: configuration)
        instances[configuration.checkoutURL] = checkout
        return checkout
    }
}
