#if canImport(UIKit) && canImport(SwiftUI)
import SwiftUI
import UIKit

extension View {
    /// Presents Payvo's hosted checkout while `sessionId` is set, then clears it and calls
    /// `onResult` once.
    ///
    /// ```swift
    /// @State private var sessionId: String?
    ///
    /// Button("Pay") { Task { sessionId = try await api.createCheckoutSession() } }
    ///     .payvoCheckout(sessionId: $sessionId) { result in
    ///         if case .completed = result { showThanks = true }
    ///     }
    /// ```
    public func payvoCheckout(
        sessionId: Binding<String?>,
        configuration: PayvoConfiguration = PayvoConfiguration(),
        onResult: @escaping @MainActor (CheckoutResult) -> Void
    ) -> some View {
        modifier(PayvoCheckoutModifier(sessionId: sessionId, configuration: configuration, onResult: onResult))
    }
}

private struct SessionItem: Identifiable {
    let id: String
}

private struct PayvoCheckoutModifier: ViewModifier {
    @Binding var sessionId: String?
    let configuration: PayvoConfiguration
    let onResult: @MainActor (CheckoutResult) -> Void

    func body(content: Content) -> some View {
        content.sheet(item: Binding(get: { sessionId.map(SessionItem.init) }, set: { if $0 == nil { sessionId = nil } })) { item in
            CheckoutSheet(sessionId: item.id, configuration: configuration) { result in
                sessionId = nil
                onResult(result)
            }
            .ignoresSafeArea(edges: .bottom)
            .interactiveDismissDisabled() // only the close button leaves, as in UIKit
        }
    }
}

private struct CheckoutSheet: UIViewControllerRepresentable {
    let sessionId: String
    let configuration: PayvoConfiguration
    let onFinish: @MainActor (CheckoutResult) -> Void

    func makeUIViewController(context: Context) -> UIViewController {
        switch PayvoCheckout(configuration: configuration).makeViewController(sessionId: sessionId, onFinish: onFinish) {
        case let .success(checkout):
            return UINavigationController(rootViewController: checkout)
        case let .failure(refusal):
            // Not during a view update: report on the next turn of the main actor.
            Task { @MainActor in onFinish(refusal.result) }
            return UIViewController()
        }
    }

    func updateUIViewController(_ controller: UIViewController, context: Context) {}
}
#endif
