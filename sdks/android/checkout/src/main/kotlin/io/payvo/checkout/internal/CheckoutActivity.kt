package io.payvo.checkout.internal

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.net.http.SslError
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import io.payvo.checkout.CheckoutError
import io.payvo.checkout.CheckoutRequest
import io.payvo.checkout.CheckoutResult
import io.payvo.checkout.PAYVO_CHECKOUT_SDK_VERSION
import io.payvo.checkout.PayvoConfig
import kotlinx.coroutines.launch

/**
 * Shows Payvo's hosted checkout in a locked-down web view and reports how it ended
 * (sdks/PROTOCOL.md). The page can't call into the app: its only channel is navigating to
 * /sdk/done, which this screen stops, and the outcome is then read from Payvo, never from the page.
 */
internal class CheckoutActivity : ComponentActivity() {

    private lateinit var base: String
    private lateinit var sessionId: String
    private lateinit var webView: WebView
    private lateinit var progress: ProgressBar
    private lateinit var errorView: View
    private lateinit var confirming: View
    private var finishing = false

    private val results by lazy { ResultClient(userAgent = "PayvoCheckoutAndroid/$PAYVO_CHECKOUT_SDK_VERSION") }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)

        val request = readRequest(intent)
        base = Protocol.normalizeBase(request.config.checkoutUrl)
            ?: return deliver(CheckoutResult.Failed(null, CheckoutError(CheckoutError.Code.INVALID_CONFIGURATION, "checkoutUrl must be an https origin (or http://10.0.2.2 for development).")))
        if (!Protocol.isSessionId(request.sessionId)) {
            return deliver(CheckoutResult.Failed(null, CheckoutError(CheckoutError.Code.INVALID_SESSION_ID, "Expected a checkout session id (cs_…) from your server.")))
        }
        sessionId = request.sessionId
        // If the screen is ever torn down without finishing, the app hears "unknown", not "canceled".
        setResult(Activity.RESULT_OK, ResultExtras.write(CheckoutResult.Failed(sessionId, CheckoutError(CheckoutError.Code.NETWORK_ERROR, "Checkout closed before Payvo confirmed the result. Check the payment from your server."))))

        if (request.config.secureWindow) window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
        setContentView(buildLayout())
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = confirmClose()
        })

        if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) {
            val platform = intent.getStringExtra(EXTRA_PLATFORM)?.takeIf { it in PLATFORMS } ?: Protocol.PLATFORM
            webView.loadUrl(Protocol.checkoutUrl(base, sessionId, platform))
        }
        if (savedInstanceState?.getBoolean(STATE_FINISHING) == true) finishCheckout()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        if (::webView.isInitialized) webView.saveState(outState)
        outState.putBoolean(STATE_FINISHING, finishing)
    }

    override fun onDestroy() {
        if (::webView.isInitialized) {
            webView.stopLoading()
            webView.destroy()
        }
        super.onDestroy()
    }

    // ── Finishing ──

    /** The customer is done (or left): read the outcome from Payvo, then hand it to the app. */
    private fun finishCheckout() {
        if (finishing) return
        finishing = true
        webView.stopLoading()
        webView.visibility = View.INVISIBLE
        errorView.visibility = View.GONE
        confirming.visibility = View.VISIBLE
        lifecycleScope.launch { deliver(results.fetch(base, sessionId)) }
    }

    private fun deliver(result: CheckoutResult) {
        setResult(Activity.RESULT_OK, ResultExtras.write(result))
        finish()
    }

    private fun confirmClose() {
        if (finishing) return
        AlertDialog.Builder(this)
            .setTitle("Leave checkout?")
            .setMessage("If you've already paid, you won't be charged again.")
            .setPositiveButton("Leave") { _, _ -> finishCheckout() }
            .setNegativeButton("Stay", null)
            .show()
    }

    // ── Web view ──

    @SuppressLint("SetJavaScriptEnabled")
    private fun configure(view: WebView) {
        view.settings.apply {
            javaScriptEnabled = true // the checkout page and card processors' fields need it
            domStorageEnabled = true // the page keeps its SDK mode across bank redirects
            allowFileAccess = false
            allowContentAccess = false
            setGeolocationEnabled(false)
            setSupportMultipleWindows(false) // target=_blank stays in this view, under this policy
            javaScriptCanOpenWindowsAutomatically = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            cacheMode = WebSettings.LOAD_NO_CACHE
            @Suppress("DEPRECATION")
            saveFormData = false
            userAgentString = "$userAgentString PayvoCheckoutAndroid/$PAYVO_CHECKOUT_SDK_VERSION"
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.SAFE_BROWSING_ENABLE)) WebSettingsCompat.setSafeBrowsingEnabled(view.settings, true)
        // 3-D Secure runs in the card processor's iframes, which need their own cookies.
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, true)
        view.webViewClient = Client()
        view.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, newProgress: Int) {
                progress.progress = newProgress
                progress.visibility = if (newProgress < 100) View.VISIBLE else View.GONE
            }
        }
    }

    private inner class Client : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val url = request.url.toString()
            if (!request.isForMainFrame) return !Protocol.allowSubframe(url)
            return when (Protocol.decide(base, url)) {
                Protocol.Decision.ALLOW -> false
                Protocol.Decision.DONE -> true.also { finishCheckout() }
                Protocol.Decision.EXTERNAL -> true.also { openExternal(url) }
                Protocol.Decision.BLOCK -> true
            }
        }

        /** Backstop: navigations that skip shouldOverrideUrlLoading (e.g. server redirects on some versions). */
        override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
            when (Protocol.decide(base, url)) {
                Protocol.Decision.DONE -> finishCheckout()
                Protocol.Decision.BLOCK -> view.stopLoading()
                else -> Unit
            }
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame && !finishing) showError()
        }

        /** Never proceed past a certificate error. */
        override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
            handler.cancel()
            if (!finishing) showError()
        }

        /** The web view's renderer crashed or was killed: finish cleanly instead of taking the app down. */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            finishCheckout()
            return true
        }
    }

    private fun openExternal(url: String) {
        when (val opened = ExternalLinks.open(this, url)) {
            is ExternalLinks.Opened.Fallback -> webView.loadUrl(opened.url)
            ExternalLinks.Opened.NoApp -> Toast.makeText(this, "No UPI app found. Choose another way to pay.", Toast.LENGTH_LONG).show()
            ExternalLinks.Opened.App -> Unit
        }
    }

    private fun showError() {
        webView.visibility = View.INVISIBLE
        errorView.visibility = View.VISIBLE
    }

    // ── Layout (code-only: no resources for the host app to clash with) ──

    private fun buildLayout(): View {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.WHITE)
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            v.updatePadding(top = bars.top, bottom = bars.bottom, left = bars.left, right = bars.right)
            WindowInsetsCompat.CONSUMED
        }

        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(10), dp(4), dp(10))
            addView(TextView(context).apply {
                text = "🔒  Secure checkout"
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
                setTypeface(typeface, Typeface.BOLD)
                setTextColor(TEXT)
            }, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
            addView(ImageButton(context).apply {
                setImageResource(android.R.drawable.ic_menu_close_clear_cancel)
                background = null
                contentDescription = "Close checkout"
                setOnClickListener { confirmClose() }
            }, LinearLayout.LayoutParams(dp(44), dp(44)))
        }

        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply { max = 100 }
        webView = WebView(this).also(::configure)
        errorView = message("Couldn't load checkout", "Check your connection and try again.", "Try again") {
            errorView.visibility = View.GONE
            webView.visibility = View.VISIBLE
            webView.reload()
        }.apply { visibility = View.GONE }
        confirming = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            visibility = View.GONE
            addView(ProgressBar(context))
            addView(label("Confirming with Payvo…", 14f, MUTED).apply { setPadding(0, dp(12), 0, 0) })
        }

        val body = FrameLayout(this).apply {
            addView(webView, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            addView(errorView, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            addView(confirming, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        }
        root.addView(header, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        root.addView(progress, LinearLayout.LayoutParams(MATCH_PARENT, dp(2)))
        root.addView(body, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        return root
    }

    private fun message(title: String, text: String, action: String, onAction: () -> Unit) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER
        setPadding(dp(32), 0, dp(32), 0)
        setBackgroundColor(Color.WHITE)
        addView(label(title, 17f, TEXT).apply { setTypeface(typeface, Typeface.BOLD) })
        addView(label(text, 14f, MUTED).apply { setPadding(0, dp(6), 0, dp(16)) })
        addView(Button(context).apply {
            this.text = action
            isAllCaps = false
            setTextColor(Color.WHITE)
            setBackgroundColor(VIOLET)
            setOnClickListener { onAction() }
        })
    }

    private fun label(text: String, sizeSp: Float, color: Int) = TextView(this).apply {
        this.text = text
        gravity = Gravity.CENTER
        setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
        setTextColor(color)
    }

    private fun dp(value: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).toInt()

    internal companion object {
        private const val EXTRA_SESSION_ID = "io.payvo.checkout.sessionId"
        private const val EXTRA_CHECKOUT_URL = "io.payvo.checkout.checkoutUrl"
        private const val EXTRA_SECURE_WINDOW = "io.payvo.checkout.secureWindow"
        private const val EXTRA_PLATFORM = "io.payvo.checkout.platform"
        private const val STATE_FINISHING = "io.payvo.checkout.finishing"
        private val PLATFORMS = setOf("android", "react-native", "flutter")

        private val VIOLET = Color.parseColor("#6C47FF")
        private val TEXT = Color.parseColor("#1A1A2E")
        private val MUTED = Color.parseColor("#5A5A72")

        fun intent(context: Context, request: CheckoutRequest, platform: String): Intent =
            Intent(context, CheckoutActivity::class.java)
                .putExtra(EXTRA_SESSION_ID, request.sessionId)
                .putExtra(EXTRA_CHECKOUT_URL, request.config.checkoutUrl)
                .putExtra(EXTRA_SECURE_WINDOW, request.config.secureWindow)
                .putExtra(EXTRA_PLATFORM, platform)

        private fun readRequest(intent: Intent) = CheckoutRequest(
            sessionId = intent.getStringExtra(EXTRA_SESSION_ID).orEmpty(),
            config = PayvoConfig(
                checkoutUrl = intent.getStringExtra(EXTRA_CHECKOUT_URL) ?: PayvoConfig.DEFAULT_CHECKOUT_URL,
                secureWindow = intent.getBooleanExtra(EXTRA_SECURE_WINDOW, true),
            ),
        )
    }
}
