package io.payvo.checkout

import android.content.Context
import android.content.Intent
import androidx.activity.result.contract.ActivityResultContract
import io.payvo.checkout.internal.CheckoutActivity
import io.payvo.checkout.internal.ResultExtras

/**
 * SDK settings. The defaults are right for production.
 *
 * @property checkoutUrl The hosted checkout origin. `https` only, except `http://10.0.2.2:<port>`
 *   or `http://localhost:<port>` for development.
 * @property secureWindow Block screenshots, screen recording and the recent-apps preview while
 *   checkout is on screen (FLAG_SECURE). Leave on in production.
 */
public data class PayvoConfig(
    val checkoutUrl: String = DEFAULT_CHECKOUT_URL,
    val secureWindow: Boolean = true,
) {
    public companion object {
        public const val DEFAULT_CHECKOUT_URL: String = "https://pay.payvo.io"
    }
}

/**
 * Opens one checkout session. Your server creates the session with its secret key and gives the
 * app only the id (`cs_…`); the app never holds an API key.
 */
public data class CheckoutRequest(
    val sessionId: String,
    val config: PayvoConfig = PayvoConfig(),
)

/**
 * Opens Payvo's hosted checkout and returns how it ended.
 *
 * ```kotlin
 * private val checkout = registerForActivityResult(PayvoCheckoutContract()) { result ->
 *     when (result) {
 *         is CheckoutResult.Completed -> showThanks()
 *         is CheckoutResult.Processing -> showConfirmingSoon()
 *         is CheckoutResult.Canceled, is CheckoutResult.Expired -> Unit
 *         is CheckoutResult.Failed -> showError(result.error.message)
 *     }
 * }
 *
 * checkout.launch(CheckoutRequest(sessionId))
 * ```
 */
public class PayvoCheckoutContract @JvmOverloads constructor(
    private val integration: Integration = Integration.NATIVE,
) : ActivityResultContract<CheckoutRequest, CheckoutResult>() {

    /** Which SDK the customer is in, for Payvo's diagnostics. Payvo's plugins set their own. */
    public enum class Integration(internal val platform: String) {
        NATIVE("android"),
        REACT_NATIVE("react-native"),
        FLUTTER("flutter"),
    }

    override fun createIntent(context: Context, input: CheckoutRequest): Intent = CheckoutActivity.intent(context, input, integration.platform)

    override fun parseResult(resultCode: Int, intent: Intent?): CheckoutResult = ResultExtras.read(intent)
}

/** The SDK's version, as sent to Payvo in the web view's user agent. */
public const val PAYVO_CHECKOUT_SDK_VERSION: String = BuildConfig.SDK_VERSION
