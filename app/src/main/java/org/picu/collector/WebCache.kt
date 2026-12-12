package org.picu.collector

import android.content.Context
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Lets the dashboard open with no internet: every dashboard file (the page itself and the libraries it loads) is saved the first time
 * it is fetched. Online, the newest copy is used and re-saved; offline, the saved copy is served.
 */
class WebCache(ctx: Context) {
    private val dir = File(ctx.filesDir, "webcache").apply { mkdirs() }
    private val hosts = setOf("esm.sh", "www.gstatic.com", "cdnjs.cloudflare.com", "fonts.googleapis.com", "fonts.gstatic.com")
    @Volatile var extraHost: String = ""
    @Volatile var onOffline: (() -> Unit)? = null

    private fun key(url: String): String =
        MessageDigest.getInstance("SHA-1").digest(url.toByteArray()).joinToString("") { "%02x".format(it) }

    fun handle(req: WebResourceRequest): WebResourceResponse? {
        if (req.method != "GET") return null
        val u = req.url
        val host = u.host ?: return null
        if (u.scheme != "https") return null
        if (host != extraHost && host !in hosts) return null
        val url = u.toString()
        val k = key(url)
        val body = File(dir, k)
        val meta = File(dir, "$k.m")
        try {
            val c = URL(url).openConnection() as HttpURLConnection
            c.connectTimeout = 7000
            c.readTimeout = 25000
            c.instanceFollowRedirects = true
            for (h in listOf("Accept", "Accept-Language", "User-Agent")) req.requestHeaders[h]?.let { c.setRequestProperty(h, it) }
            val code = c.responseCode
            if (code in 200..299) {
                val bytes = c.inputStream.use { it.readBytes() }
                val ct = c.contentType ?: "application/octet-stream"
                try { body.writeBytes(bytes); meta.writeText(ct) } catch (_: Exception) {}
                return respond(bytes, ct)
            }
            c.disconnect()
        } catch (_: Exception) {
            // no connection: fall through to the saved copy
        }
        if (body.exists() && meta.exists()) {
            return try {
                if (host == extraHost) onOffline?.invoke()
                respond(body.readBytes(), meta.readText())
            } catch (_: Exception) { null }
        }
        return null
    }

    private fun respond(bytes: ByteArray, ct: String): WebResourceResponse {
        val mime = ct.substringBefore(';').trim().ifEmpty { "application/octet-stream" }
        val enc = Regex("charset=([^;]+)", RegexOption.IGNORE_CASE).find(ct)?.groupValues?.get(1)?.trim()
        val r = WebResourceResponse(mime, enc, ByteArrayInputStream(bytes))
        r.responseHeaders = mapOf("Access-Control-Allow-Origin" to "*")
        return r
    }
}
