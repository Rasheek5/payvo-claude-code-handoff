package io.payvo.checkout.internal

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import java.net.URISyntaxException

/**
 * Hands UPI links to the customer's payment app. `intent:` URLs come from web pages, so they
 * are cleaned before use: a page must never be able to open the host app's private screens,
 * address a specific component, or grant itself URI permissions (the "intent scheme" attack).
 */
internal object ExternalLinks {
    private const val FALLBACK_URL = "browser_fallback_url"

    sealed interface Opened {
        data object App : Opened
        /** No app could take it; the page asked to go here instead (https only). */
        data class Fallback(val url: String) : Opened
        data object NoApp : Opened
    }

    fun open(context: Context, url: String): Opened {
        val intent = safeIntent(url) ?: return Opened.NoApp
        return try {
            context.startActivity(intent)
            Opened.App
        } catch (_: ActivityNotFoundException) {
            intent.getStringExtra(FALLBACK_URL)?.takeIf { it.startsWith("https://") }?.let { Opened.Fallback(it) } ?: Opened.NoApp
        } catch (_: SecurityException) {
            Opened.NoApp
        }
    }

    private fun safeIntent(url: String): Intent? {
        val intent = if (url.startsWith("intent:")) {
            try {
                Intent.parseUri(url, Intent.URI_INTENT_SCHEME)
            } catch (_: URISyntaxException) {
                return null
            }
        } else {
            Intent(Intent.ACTION_VIEW, Uri.parse(url))
        }
        return intent.apply {
            component = null
            selector = null
            action = Intent.ACTION_VIEW
            addCategory(Intent.CATEGORY_BROWSABLE)
            // Keep only "start a new task"; drop URI grants and anything else the page set.
            flags = Intent.FLAG_ACTIVITY_NEW_TASK
        }
    }
}
