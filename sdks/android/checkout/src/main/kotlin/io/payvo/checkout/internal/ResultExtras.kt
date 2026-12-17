package io.payvo.checkout.internal

import android.content.Intent
import io.payvo.checkout.CheckoutError
import io.payvo.checkout.CheckoutResult

/** The result as plain intent extras: no Parcelable, nothing for another app to deserialise. */
internal object ResultExtras {
    private const val STATUS = "io.payvo.checkout.result.status"
    private const val SESSION_ID = "io.payvo.checkout.result.sessionId"
    private const val PAYMENT_ID = "io.payvo.checkout.result.paymentId"
    private const val ERROR_CODE = "io.payvo.checkout.result.errorCode"
    private const val ERROR_MESSAGE = "io.payvo.checkout.result.errorMessage"

    fun write(result: CheckoutResult): Intent = Intent().apply {
        val map = result.toMap()
        putExtra(STATUS, map["status"])
        putExtra(SESSION_ID, map["sessionId"])
        putExtra(PAYMENT_ID, map["paymentId"])
        putExtra(ERROR_CODE, map["errorCode"])
        putExtra(ERROR_MESSAGE, map["errorMessage"])
    }

    fun read(intent: Intent?): CheckoutResult {
        val sessionId = intent?.getStringExtra(SESSION_ID)
        val paymentId = intent?.getStringExtra(PAYMENT_ID)
        val missing = CheckoutResult.Failed(sessionId, CheckoutError(CheckoutError.Code.UNEXPECTED_RESPONSE, "Checkout ended without a result. Check the payment from your server."))
        return when (intent?.getStringExtra(STATUS)) {
            "completed" -> if (sessionId != null && paymentId != null) CheckoutResult.Completed(sessionId, paymentId) else missing
            "processing" -> if (sessionId != null && paymentId != null) CheckoutResult.Processing(sessionId, paymentId) else missing
            "canceled" -> sessionId?.let { CheckoutResult.Canceled(it) } ?: missing
            "expired" -> sessionId?.let { CheckoutResult.Expired(it) } ?: missing
            "failed" -> CheckoutResult.Failed(
                sessionId,
                CheckoutError(
                    CheckoutError.Code.fromWire(intent.getStringExtra(ERROR_CODE)) ?: CheckoutError.Code.UNEXPECTED_RESPONSE,
                    intent.getStringExtra(ERROR_MESSAGE).orEmpty(),
                ),
            )
            else -> missing
        }
    }
}
