#if canImport(UIKit)
import UIKit

/// Opens Payvo's hosted checkout and returns how it ended.
///
/// ```swift
/// let checkout = PayvoCheckout()
///
/// // Your server creates the session with its secret key and returns only its id ("cs_…").
/// let result = await checkout.present(sessionId: sessionId, from: self)
/// switch result {
/// case .completed: showThanks()
/// case .processing: showConfirmingSoon()
/// case .canceled, .expired: break
/// case .failed(_, let error): showError(error.message)
/// }
/// ```
@MainActor
public final class PayvoCheckout {
    public let configuration: PayvoConfiguration
    private var isOpen = false

    public init(configuration: PayvoConfiguration = PayvoConfiguration()) {
        self.configuration = configuration
    }

    /// Presents checkout over `presenter`. `completion` runs once, on the main actor, after checkout is dismissed.
    public func present(sessionId: String, from presenter: UIViewController, completion: @escaping @MainActor (CheckoutResult) -> Void) {
        let checkout: CheckoutViewController
        switch makeViewController(sessionId: sessionId, onFinish: { [weak self] result in
            presenter.dismiss(animated: true) {
                self?.isOpen = false
                completion(result)
            }
        }) {
        case let .success(controller): checkout = controller
        case let .failure(refusal): return completion(refusal.result)
        }

        isOpen = true
        let navigation = UINavigationController(rootViewController: checkout)
        navigation.modalPresentationStyle = .pageSheet
        presenter.present(navigation, animated: true)
    }

    /// Presents checkout over `presenter` and returns once it is dismissed.
    public func present(sessionId: String, from presenter: UIViewController) async -> CheckoutResult {
        await withCheckedContinuation { continuation in
            present(sessionId: sessionId, from: presenter) { continuation.resume(returning: $0) }
        }
    }

    /// The checkout screen, or why it can't open. Shared with the SwiftUI modifier.
    func makeViewController(sessionId: String, onFinish: @escaping @MainActor (CheckoutResult) -> Void) -> Result<CheckoutViewController, Refusal> {
        guard !isOpen else { return .failure(Refusal(.failed(sessionId: sessionId, error: CheckoutError(.alreadyOpen, "A checkout is already open.")))) }
        guard let base = CheckoutProtocol.normalizeBase(configuration.checkoutURL) else {
            return .failure(Refusal(.failed(sessionId: nil, error: CheckoutError(.invalidConfiguration, "checkoutURL must be an https origin (or http://localhost for development)."))))
        }
        guard CheckoutProtocol.isSessionId(sessionId) else {
            return .failure(Refusal(.failed(sessionId: nil, error: CheckoutError(.invalidSessionId, "Expected a checkout session id (cs_…) from your server."))))
        }
        return .success(CheckoutViewController(base: base, sessionId: sessionId, platform: configuration.integration.rawValue, onFinish: onFinish))
    }

    struct Refusal: Error {
        let result: CheckoutResult
        init(_ result: CheckoutResult) { self.result = result }
    }
}
#endif
