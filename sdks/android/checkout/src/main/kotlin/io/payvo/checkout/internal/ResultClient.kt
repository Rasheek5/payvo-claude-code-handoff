package io.payvo.checkout.internal

import io.payvo.checkout.CheckoutError
import io.payvo.checkout.CheckoutResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** Reads the outcome from Payvo: 3 tries on network errors and 5xx, 10 s each (sdks/PROTOCOL.md). */
internal class ResultClient(private val userAgent: String) {

    suspend fun fetch(base: String, sessionId: String): CheckoutResult = withContext(Dispatchers.IO) {
        for (delayMs in RETRY_DELAYS_MS + null) {
            when (val outcome = attempt(base, sessionId)) {
                is Outcome.Done -> return@withContext outcome.result
                Outcome.Retry -> delayMs?.let { delay(it) }
            }
        }
        CheckoutResult.Failed(sessionId, CheckoutError(CheckoutError.Code.NETWORK_ERROR, "Couldn't reach Payvo to confirm the result. Check the payment from your server."))
    }

    private sealed interface Outcome {
        data class Done(val result: CheckoutResult) : Outcome
        data object Retry : Outcome
    }

    private fun attempt(base: String, sessionId: String): Outcome {
        val connection = URL(Protocol.resultUrl(base, sessionId)).openConnection() as HttpURLConnection
        return try {
            connection.apply {
                requestMethod = "GET"
                connectTimeout = TIMEOUT_MS
                readTimeout = TIMEOUT_MS
                useCaches = false
                instanceFollowRedirects = false
                setRequestProperty("Accept", "application/json")
                setRequestProperty("User-Agent", userAgent)
            }
            val status = connection.responseCode
            when {
                status == 404 -> Outcome.Done(CheckoutResult.Failed(sessionId, CheckoutError(CheckoutError.Code.SESSION_NOT_FOUND, "This checkout session does not exist.")))
                status in 200..299 -> {
                    val body = connection.inputStream.bufferedReader().use { it.readText() }
                    Outcome.Done(Protocol.toResult(sessionId, runCatching { JSONObject(body) }.getOrNull()))
                }
                status >= 500 -> Outcome.Retry
                else -> Outcome.Done(CheckoutResult.Failed(sessionId, CheckoutError(CheckoutError.Code.UNEXPECTED_RESPONSE, "Payvo responded $status.")))
            }
        } catch (_: IOException) {
            Outcome.Retry
        } finally {
            connection.disconnect()
        }
    }

    private companion object {
        const val TIMEOUT_MS = 10_000
        val RETRY_DELAYS_MS: List<Long?> = listOf(500L, 1_000L)
    }
}
