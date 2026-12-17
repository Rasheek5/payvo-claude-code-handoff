package io.payvo.checkout

import org.junit.Assert.assertEquals
import org.junit.Test

/** The wire form must match what the React Native and Flutter plugins expect. */
class CheckoutResultTest {
    @Test
    fun wireForm() {
        assertEquals(
            mapOf("status" to "completed", "sessionId" to "cs_1", "paymentId" to "pay_1"),
            CheckoutResult.Completed("cs_1", "pay_1").toMap(),
        )
        assertEquals(
            mapOf("status" to "failed", "sessionId" to null, "errorCode" to "network_error", "errorMessage" to "Offline"),
            CheckoutResult.Failed(null, CheckoutError(CheckoutError.Code.NETWORK_ERROR, "Offline")).toMap(),
        )
    }

    @Test
    fun everyErrorCodeRoundTrips() {
        CheckoutError.Code.entries.forEach { assertEquals(it, CheckoutError.Code.fromWire(it.wire)) }
    }
}
