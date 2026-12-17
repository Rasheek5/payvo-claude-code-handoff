package io.payvo.checkout

/**
 * How a checkout ended, as Payvo reports it (sdks/PROTOCOL.md). For your UI only: fulfil orders
 * from the `payment.succeeded` webhook or your server, never from the app.
 */
public sealed class CheckoutResult {
    public abstract val sessionId: String?

    /** Paid. */
    public data class Completed(override val sessionId: String, val paymentId: String) : CheckoutResult()

    /** Paid or paying, not confirmed yet (bank transfer, QR, review). It may still succeed: wait for the webhook. */
    public data class Processing(override val sessionId: String, val paymentId: String) : CheckoutResult()

    /** The customer left without paying. */
    public data class Canceled(override val sessionId: String) : CheckoutResult()

    /** The session ran out before it was paid. Create a new one to try again. */
    public data class Expired(override val sessionId: String) : CheckoutResult()

    /** The SDK couldn't tell. The payment may still have gone through: check from your server. */
    public data class Failed(override val sessionId: String?, val error: CheckoutError) : CheckoutResult()

    /** The wire form Payvo's React Native and Flutter plugins pass to JavaScript and Dart. */
    public fun toMap(): Map<String, String?> = when (this) {
        is Completed -> mapOf("status" to "completed", "sessionId" to sessionId, "paymentId" to paymentId)
        is Processing -> mapOf("status" to "processing", "sessionId" to sessionId, "paymentId" to paymentId)
        is Canceled -> mapOf("status" to "canceled", "sessionId" to sessionId)
        is Expired -> mapOf("status" to "expired", "sessionId" to sessionId)
        is Failed -> mapOf("status" to "failed", "sessionId" to sessionId, "errorCode" to error.code.wire, "errorMessage" to error.message)
    }
}

public data class CheckoutError(val code: Code, val message: String) {
    public enum class Code(public val wire: String) {
        INVALID_SESSION_ID("invalid_session_id"),
        INVALID_CONFIGURATION("invalid_configuration"),
        SESSION_NOT_FOUND("session_not_found"),
        NETWORK_ERROR("network_error"),
        UNEXPECTED_RESPONSE("unexpected_response"),
        ALREADY_OPEN("already_open"),
        ;

        public companion object {
            public fun fromWire(wire: String?): Code? = entries.firstOrNull { it.wire == wire }
        }
    }
}
