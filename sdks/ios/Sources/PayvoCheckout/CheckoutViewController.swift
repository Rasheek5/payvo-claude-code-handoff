#if canImport(UIKit)
import UIKit
import WebKit

/// Shows Payvo's hosted checkout in a locked-down web view and reports how it ended
/// (sdks/PROTOCOL.md). The page can't call into the app: there are no script message handlers, its
/// only channel is navigating to /sdk/done, which this screen stops, and the outcome is then read
/// from Payvo, never from the page.
///
/// It never dismisses itself: it calls `onFinish` once, and whoever presented it dismisses it.
@MainActor
final class CheckoutViewController: UIViewController {
    private let base: String
    private let sessionId: String
    private let platform: String
    private let onFinish: @MainActor (CheckoutResult) -> Void
    private let results = ResultClient()

    private var webView: WKWebView!
    private let progress = UIProgressView(progressViewStyle: .bar)
    private let confirming = UIActivityIndicatorView(style: .large)
    private var errorView: UIView!
    private var progressObservation: NSKeyValueObservation?
    private var finished = false

    init(base: String, sessionId: String, platform: String, onFinish: @escaping @MainActor (CheckoutResult) -> Void) {
        self.base = base
        self.sessionId = sessionId
        self.platform = platform
        self.onFinish = onFinish
        super.init(nibName: nil, bundle: nil)
        // Only the close button leaves: a stray swipe must not abandon a payment in progress.
        isModalInPresentation = true
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        title = "Secure checkout"
        navigationItem.rightBarButtonItem = UIBarButtonItem(systemItem: .close, primaryAction: UIAction { [weak self] _ in self?.confirmClose() })

        webView = makeWebView()
        errorView = makeErrorView()
        errorView.isHidden = true
        confirming.hidesWhenStopped = true

        for subview in [webView!, errorView!, progress, confirming] {
            subview.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(subview)
        }
        let guide = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: guide.topAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            errorView.centerYAnchor.constraint(equalTo: guide.centerYAnchor),
            errorView.leadingAnchor.constraint(equalTo: guide.leadingAnchor, constant: 32),
            errorView.trailingAnchor.constraint(equalTo: guide.trailingAnchor, constant: -32),
            progress.topAnchor.constraint(equalTo: guide.topAnchor),
            progress.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            progress.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            confirming.centerXAnchor.constraint(equalTo: guide.centerXAnchor),
            confirming.centerYAnchor.constraint(equalTo: guide.centerYAnchor),
        ])

        webView.load(URLRequest(url: CheckoutProtocol.checkoutURL(base: base, sessionId: sessionId, platform: platform)))
    }

    // MARK: Finishing

    /// The customer is done (or left): read the outcome from Payvo, then hand it to the app.
    private func finish() {
        guard !finished else { return }
        finished = true
        webView.stopLoading()
        webView.isHidden = true
        errorView.isHidden = true
        progress.isHidden = true
        navigationItem.rightBarButtonItem?.isEnabled = false
        confirming.startAnimating()
        Task {
            let result = await results.fetch(base: base, sessionId: sessionId)
            onFinish(result)
        }
    }

    private func confirmClose() {
        guard !finished else { return }
        let alert = UIAlertController(title: "Leave checkout?", message: "If you've already paid, you won't be charged again.", preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Stay", style: .cancel))
        alert.addAction(UIAlertAction(title: "Leave", style: .destructive) { [weak self] _ in self?.finish() })
        present(alert, animated: true)
    }

    // MARK: Web view

    private func makeWebView() -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent() // nothing kept after checkout closes
        config.preferences.isFraudulentWebsiteWarningEnabled = true
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.dataDetectorTypes = []
        config.applicationNameForUserAgent = "PayvoCheckoutiOS/\(payvoCheckoutSDKVersion)"

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsLinkPreview = false
        webView.allowsBackForwardNavigationGestures = false
        progressObservation = webView.observe(\.estimatedProgress, options: [.new]) { [weak self] webView, _ in
            let value = Float(webView.estimatedProgress)
            MainActor.assumeIsolated {
                self?.progress.setProgress(value, animated: true)
                self?.progress.isHidden = value >= 1
            }
        }
        return webView
    }

    private func makeErrorView() -> UIView {
        let title = UILabel()
        title.text = "Couldn't load checkout"
        title.font = .preferredFont(forTextStyle: .headline)
        let text = UILabel()
        text.text = "Check your connection and try again."
        text.font = .preferredFont(forTextStyle: .subheadline)
        text.textColor = .secondaryLabel
        text.numberOfLines = 0
        text.textAlignment = .center
        var style = UIButton.Configuration.filled()
        style.title = "Try again"
        style.baseBackgroundColor = UIColor(red: 0x6C / 255, green: 0x47 / 255, blue: 0xFF / 255, alpha: 1)
        let retry = UIButton(configuration: style, primaryAction: UIAction { [weak self] _ in
            self?.errorView.isHidden = true
            self?.webView.isHidden = false
            self?.webView.reload()
        })
        let stack = UIStackView(arrangedSubviews: [title, text, retry])
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 10
        return stack
    }

    private func showError() {
        guard !finished else { return }
        webView.isHidden = true
        errorView.isHidden = false
    }

    private func openExternal(_ url: URL) {
        UIApplication.shared.open(url) { [weak self] opened in
            guard !opened, let self else { return }
            let alert = UIAlertController(title: "No UPI app found", message: "Choose another way to pay.", preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "OK", style: .default))
            self.present(alert, animated: true)
        }
    }
}

extension CheckoutViewController: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url?.absoluteString else { return decisionHandler(.cancel) }
        if let frame = action.targetFrame, !frame.isMainFrame {
            return decisionHandler(CheckoutProtocol.allowSubframe(url) ? .allow : .cancel)
        }
        switch CheckoutProtocol.decide(base: base, url: url) {
        case .allow:
            decisionHandler(.allow)
        case .done:
            decisionHandler(.cancel)
            finish()
        case .external:
            decisionHandler(.cancel)
            if let target = action.request.url { openExternal(target) }
        case .block:
            decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { showError() }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { showError() }
    }

    /// The web content process crashed or was killed: finish cleanly instead of showing a blank page.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        finish()
    }
}

extension CheckoutViewController: WKUIDelegate {
    /// `target=_blank` and `window.open`: load in this view, under the same navigation policy.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if action.targetFrame == nil { webView.load(action.request) }
        return nil
    }
}
#endif
