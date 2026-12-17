package io.payvo.checkout

import io.payvo.checkout.internal.Protocol
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The cases every Payvo SDK runs (sdks/protocol/vectors.json). */
class ProtocolVectorsTest {
    private val vectors = JSONObject(File(System.getProperty("payvo.vectors")!!).readText())

    private fun JSONArray.objects() = (0 until length()).map { getJSONObject(it) }
    private fun JSONArray.strings() = (0 until length()).map { getString(it) }

    @Test
    fun sessionIds() {
        val ids = vectors.getJSONObject("sessionIds")
        ids.getJSONArray("valid").strings().forEach { assertTrue(it, Protocol.isSessionId(it)) }
        ids.getJSONArray("invalid").strings().forEach { assertFalse(it, Protocol.isSessionId(it)) }
    }

    @Test
    fun checkoutBases() {
        val bases = vectors.getJSONObject("checkoutBases")
        bases.getJSONArray("valid").objects().forEach { assertEquals(it.getString("input"), it.getString("normalized"), Protocol.normalizeBase(it.getString("input"))) }
        bases.getJSONArray("invalid").strings().forEach { assertNull(it, Protocol.normalizeBase(it)) }
    }

    @Test
    fun checkoutAndResultUrls() {
        vectors.getJSONArray("checkoutUrls").objects().filter { !it.has("origin") }.forEach {
            assertEquals(it.getString("expected"), Protocol.checkoutUrl(it.getString("base"), it.getString("sessionId"), it.getString("platform")))
        }
        vectors.getJSONArray("resultUrls").objects().forEach {
            assertEquals(it.getString("expected"), Protocol.resultUrl(it.getString("base"), it.getString("sessionId")))
        }
    }

    @Test
    fun navigation() {
        vectors.getJSONArray("navigation").objects().forEach {
            val decision = Protocol.decide(it.getString("base"), it.getString("url"))
            assertEquals(it.getString("url"), it.getString("decision").uppercase(), decision.name)
        }
    }

    @Test
    fun results() {
        vectors.getJSONArray("results").objects().forEach {
            val result = Protocol.toResult(it.getString("sessionId"), it.getJSONObject("response"))
            val expected = it.getJSONObject("expected")
            val wire = result.toMap()
            assertEquals(expected.toString(), expected.getString("status"), wire["status"])
            assertEquals(expected.getString("sessionId"), wire["sessionId"])
            if (expected.has("paymentId")) assertEquals(expected.getString("paymentId"), wire["paymentId"])
            if (expected.has("errorCode")) assertEquals(expected.getString("errorCode"), wire["errorCode"])
        }
    }

    @Test
    fun subframesMayOnlyLoadHttpsOrAbout() {
        assertTrue(Protocol.allowSubframe("https://js.stripe.com/v3/elements"))
        assertTrue(Protocol.allowSubframe("about:srcdoc"))
        assertFalse(Protocol.allowSubframe("http://js.stripe.com/"))
        assertFalse(Protocol.allowSubframe("javascript:alert(1)"))
    }
}
