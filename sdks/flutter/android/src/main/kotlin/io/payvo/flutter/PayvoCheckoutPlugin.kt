package io.payvo.flutter

import android.content.Intent
import io.flutter.embedding.engine.plugins.FlutterPlugin
import io.flutter.embedding.engine.plugins.activity.ActivityAware
import io.flutter.embedding.engine.plugins.activity.ActivityPluginBinding
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import io.flutter.plugin.common.PluginRegistry
import io.payvo.checkout.CheckoutError
import io.payvo.checkout.CheckoutRequest
import io.payvo.checkout.CheckoutResult
import io.payvo.checkout.PayvoCheckoutContract
import io.payvo.checkout.PayvoConfig

/**
 * Dart's door to the Payvo Android SDK. Everything that matters for security (the web view,
 * navigation policy, reading the result from Payvo) happens in the SDK; this only starts its
 * screen and passes the result back.
 */
class PayvoCheckoutPlugin : FlutterPlugin, MethodChannel.MethodCallHandler, ActivityAware, PluginRegistry.ActivityResultListener {

    private val contract = PayvoCheckoutContract(PayvoCheckoutContract.Integration.FLUTTER)
    private var channel: MethodChannel? = null
    private var activity: ActivityPluginBinding? = null
    private var pending: MethodChannel.Result? = null

    override fun onAttachedToEngine(binding: FlutterPlugin.FlutterPluginBinding) {
        channel = MethodChannel(binding.binaryMessenger, CHANNEL).also { it.setMethodCallHandler(this) }
    }

    override fun onDetachedFromEngine(binding: FlutterPlugin.FlutterPluginBinding) {
        channel?.setMethodCallHandler(null)
        channel = null
    }

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        if (call.method != "open") return result.notImplemented()
        val sessionId = call.argument<String>("sessionId").orEmpty()
        val host = activity?.activity ?: return result.error("no_activity", "There is no screen to show checkout on.", null)
        if (pending != null) {
            return result.success(CheckoutResult.Failed(sessionId, CheckoutError(CheckoutError.Code.ALREADY_OPEN, "A checkout is already open.")).toMap())
        }
        pending = result
        val config = PayvoConfig(checkoutUrl = call.argument<String>("checkoutUrl") ?: PayvoConfig.DEFAULT_CHECKOUT_URL)
        host.startActivityForResult(contract.createIntent(host, CheckoutRequest(sessionId, config)), REQUEST_CODE)
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?): Boolean {
        if (requestCode != REQUEST_CODE) return false
        pending?.success(contract.parseResult(resultCode, data).toMap())
        pending = null
        return true
    }

    override fun onAttachedToActivity(binding: ActivityPluginBinding) {
        activity = binding
        binding.addActivityResultListener(this)
    }

    override fun onDetachedFromActivityForConfigChanges() = onDetachedFromActivity()

    override fun onReattachedToActivityForConfigChanges(binding: ActivityPluginBinding) = onAttachedToActivity(binding)

    override fun onDetachedFromActivity() {
        activity?.removeActivityResultListener(this)
        activity = null
    }

    private companion object {
        const val CHANNEL = "io.payvo/checkout"
        const val REQUEST_CODE = 0x5056 // "PV"
    }
}
