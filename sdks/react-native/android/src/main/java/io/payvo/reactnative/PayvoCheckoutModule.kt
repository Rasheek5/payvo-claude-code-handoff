package io.payvo.reactnative

import android.app.Activity
import android.content.Intent
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import io.payvo.checkout.CheckoutError
import io.payvo.checkout.CheckoutRequest
import io.payvo.checkout.CheckoutResult
import io.payvo.checkout.PayvoCheckoutContract
import io.payvo.checkout.PayvoConfig

/**
 * JavaScript's door to the Payvo Android SDK. Everything that matters for security (the web
 * view, navigation policy, reading the result from Payvo) happens in the SDK; this only starts
 * its screen and passes the result back.
 */
class PayvoCheckoutModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context), ActivityEventListener {

    private val contract = PayvoCheckoutContract(PayvoCheckoutContract.Integration.REACT_NATIVE)
    private var pending: Promise? = null

    init {
        context.addActivityEventListener(this)
    }

    override fun getName(): String = NAME

    @ReactMethod
    fun open(sessionId: String, checkoutUrl: String?, promise: Promise) {
        val activity = context.currentActivity ?: return promise.reject("no_activity", "There is no screen to show checkout on.")
        if (pending != null) {
            return promise.resolve(wire(CheckoutResult.Failed(sessionId, CheckoutError(CheckoutError.Code.ALREADY_OPEN, "A checkout is already open."))))
        }
        pending = promise
        val config = PayvoConfig(checkoutUrl = checkoutUrl ?: PayvoConfig.DEFAULT_CHECKOUT_URL)
        activity.startActivityForResult(contract.createIntent(activity, CheckoutRequest(sessionId, config)), REQUEST_CODE)
    }

    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != REQUEST_CODE) return
        val promise = pending ?: return
        pending = null
        promise.resolve(wire(contract.parseResult(resultCode, data)))
    }

    override fun onNewIntent(intent: Intent) = Unit

    override fun invalidate() {
        context.removeActivityEventListener(this)
        super.invalidate()
    }

    private fun wire(result: CheckoutResult) = Arguments.makeNativeMap(result.toMap())

    companion object {
        const val NAME = "PayvoCheckoutModule"
        private const val REQUEST_CODE = 0x5056 // "PV"
    }
}
