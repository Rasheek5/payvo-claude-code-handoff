package io.payvo.checkout.internal

import io.payvo.checkout.CheckoutError
import io.payvo.checkout.CheckoutResult
import org.json.JSONObject
import java.net.URI
import java.net.URLEncoder

/**
 * The checkout SDK protocol, v1 (sdks/PROTOCOL.md). Plain Kotlin, no Android types, so the JVM
 * unit tests run it against sdks/protocol/vectors.json, the cases every Payvo SDK runs.
 */
internal object Protocol {
    const val PLATFORM = "android"
    private const val DONE_PATH = "/sdk/done"
    private val SESSION_ID = Regex("^cs_[A-Za-z0-9_-]{20}$")
    private val DEV_HOSTS = setOf("localhost", "127.0.0.1", "10.0.2.2")

    /** Schemes UPI apps answer to: handed to the OS so the customer can pay in their app. */
    private val EXTERNAL_SCHEMES = setOf("upi", "intent", "tez", "phonepe", "paytmmp", "credpay")

    enum class Decision { ALLOW, DONE, EXTERNAL, BLOCK }

    fun isSessionId(value: String): Boolean = SESSION_ID.matches(value)

    /** The checkout origin, or null if it isn't one Payvo allows. */
    fun normalizeBase(input: String): String? {
        if (input.contains('?') || input.contains('#')) return null
        val uri = parse(input) ?: return null
        val scheme = uri.scheme?.lowercase() ?: return null
        val host = uri.host?.lowercase() ?: return null
        val secure = scheme == "https" || (scheme == "http" && host in DEV_HOSTS)
        val originOnly = (uri.rawPath.isNullOrEmpty() || uri.rawPath == "/") && uri.rawUserInfo == null
        if (!secure || !originOnly) return null
        val defaultPort = if (scheme == "https") 443 else 80
        val port = if (uri.port == -1 || uri.port == defaultPort) "" else ":${uri.port}"
        return "$scheme://$host$port"
    }

    fun checkoutUrl(base: String, sessionId: String, platform: String = PLATFORM): String =
        "$base/c/$sessionId?payvo_sdk=${URLEncoder.encode(platform, "UTF-8")}"

    fun resultUrl(base: String, sessionId: String): String = "$base/sdk/v1/sessions/$sessionId"

    /** What the web view may do with a main-frame navigation. */
    fun decide(base: String, url: String): Decision {
        if (url == "about:blank") return Decision.ALLOW
        val uri = parse(url) ?: return Decision.BLOCK
        val scheme = uri.scheme?.lowercase() ?: return Decision.BLOCK
        return when {
            scheme in EXTERNAL_SCHEMES -> Decision.EXTERNAL
            scheme != "https" && scheme != "http" -> Decision.BLOCK
            originOf(uri) == base && uri.rawPath == DONE_PATH -> Decision.DONE
            scheme == "https" -> Decision.ALLOW
            // http only on the development checkout itself.
            originOf(uri) == base -> Decision.ALLOW
            else -> Decision.BLOCK
        }
    }

    /** Card fields and 3-D Secure frames: https or about: only. */
    fun allowSubframe(url: String): Boolean = url.startsWith("https://") || url.startsWith("about:")

    /** Payvo's answer as the app's result. Anything unexpected is a failure, never a guess. */
    fun toResult(sessionId: String, body: JSONObject?): CheckoutResult {
        val unexpected = CheckoutResult.Failed(sessionId, CheckoutError(CheckoutError.Code.UNEXPECTED_RESPONSE, "Payvo returned an unexpected response."))
        if (body == null || body.optString("sessionId") != sessionId) return unexpected
        val paymentId = body.optString("paymentId").takeIf { body.has("paymentId") && !body.isNull("paymentId") && it.isNotEmpty() }
        return when (body.optString("status")) {
            "completed" -> paymentId?.let { CheckoutResult.Completed(sessionId, it) } ?: unexpected
            "processing" -> paymentId?.let { CheckoutResult.Processing(sessionId, it) } ?: unexpected
            "open" -> CheckoutResult.Canceled(sessionId)
            "expired" -> CheckoutResult.Expired(sessionId)
            else -> unexpected
        }
    }

    private fun originOf(uri: URI): String? = uri.scheme?.let { scheme ->
        val defaultPort = if (scheme.equals("https", true)) 443 else 80
        val port = if (uri.port == -1 || uri.port == defaultPort) "" else ":${uri.port}"
        "${scheme.lowercase()}://${uri.host?.lowercase() ?: return null}$port"
    }

    private fun parse(value: String): URI? = try {
        URI(value)
    } catch (_: Exception) {
        null
    }
}
