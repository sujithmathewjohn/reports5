package org.picu.collector

import android.annotation.SuppressLint
import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.util.Base64
import android.view.View
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.JsResult
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import java.io.File

/**
 * Runs the daily update with nobody looking: a hidden browser opens e-Sushrut (already logged in, or logs in with the saved login),
 * runs the same collector as the Collect tab ("new reports only"), then checks the new results for critical findings and notifies.
 */
class BgRunner(private val svc: CollectorService) {
    private val ctx: Context = svc.applicationContext
    private val h = Handler(Looper.getMainLooper())
    private val prefs = ctx.getSharedPreferences("store", Context.MODE_PRIVATE)
    private val creds = Creds(ctx)
    private var web: WebView? = null
    private var finished = false
    private var runStarted = false
    private var phase = 0                  // 0 = e-Sushrut, 1 = reading results for alerts
    private var curHost = ""
    private var newCount = 0
    private var badCount = 0
    private var startRetries = 0
    private var shimJs = ""
    private var contentJs = ""
    private var afJs = ""
    private val startRunnable = Runnable { startRun() }

    private fun asset(name: String) = ctx.assets.open(name).bufferedReader(Charsets.UTF_8).use { it.readText() }
    private fun safe(s: String) = s.replace(Regex("[^A-Za-z0-9_.-]+"), "_").trim('_').ifEmpty { "x" }
    private fun pdfDir() = File(ctx.filesDir, "pdfs")

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    fun start() {
        if (AutoCollect.fgRunning) { finish("busy", "An update was already running in the app, so the scheduled update was skipped."); return }
        try {
            shimJs = asset("shim.js"); contentJs = asset("content.js"); afJs = asset("autofill.js")
            val loader = WebViewAssetLoader.Builder().setDomain("app.local").addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(ctx)).build()
            val w = WebView(ctx)
            val s = w.settings
            s.javaScriptEnabled = true
            s.domStorageEnabled = true
            s.useWideViewPort = true
            s.loadWithOverviewMode = false
            s.setSupportMultipleWindows(true)
            s.javaScriptCanOpenWindowsAutomatically = true
            s.allowFileAccess = false
            s.userAgentString = s.userAgentString.replace("; wv", "")
            CookieManager.getInstance().setAcceptCookie(true)
            w.addJavascriptInterface(Bridge(), "Native")
            w.webChromeClient = object : WebChromeClient() {
                override fun onCreateWindow(view: WebView?, isDialog: Boolean, isUserGesture: Boolean, resultMsg: android.os.Message?): Boolean = false
                override fun onJsAlert(view: WebView?, url: String?, message: String?, result: JsResult): Boolean { result.confirm(); return true }
                override fun onJsConfirm(view: WebView?, url: String?, message: String?, result: JsResult): Boolean { result.confirm(); return true }
            }
            w.webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                    loader.shouldInterceptRequest(request.url)

                override fun onPageFinished(view: WebView, url: String?) {
                    val host = Uri.parse(url ?: "").host ?: ""
                    curHost = host
                    if (phase == 0 && host.endsWith("e-sushrutnx.in") && !runStarted) {
                        val viewport = "(function(){var m=document.querySelector('meta[name=viewport]');if(!m){m=document.createElement('meta');m.name='viewport';(document.head||document.documentElement).appendChild(m);}m.setAttribute('content','width=1000');})();"
                        view.evaluateJavascript("window.__bgAuto=true;\n" + viewport + "\n" + shimJs + "\n" + contentJs + "\n" + afJs, null)
                        h.removeCallbacks(startRunnable)
                        h.postDelayed({ view.evaluateJavascript("window.__picuAutoLogin&&window.__picuAutoLogin();", null) }, 4000)
                        h.postDelayed(startRunnable, 11000)
                    }
                }
            }
            web = w
            w.measure(View.MeasureSpec.makeMeasureSpec(1000, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(1800, View.MeasureSpec.EXACTLY))
            w.layout(0, 0, 1000, 1800)
            w.onResume()
            w.resumeTimers()
            w.loadUrl(MainActivity.ESU_URL)
            h.postDelayed({ finish("timeout", "The scheduled update took too long and was stopped. Open the app and use Update > Update now.") }, 40 * 60 * 1000L)
        } catch (e: Exception) {
            finish("error", "The background run could not start: " + (e.message ?: e.toString()))
        }
    }

    private fun startRun() {
        val w = web ?: return
        if (finished) return
        w.evaluateJavascript("(window.__cultureCollectorApi&&window.__cultureCollectorApi.daily)?(window.__cultureCollectorApi.daily(),'started'):'wait'") { r ->
            if (r != null && r.contains("started")) { runStarted = true }
            else if (++startRetries < 8) h.postDelayed(startRunnable, 4000)
            else finish("error", "e-Sushrut did not load properly in the background. Open the app and use Update > Update now.")
        }
    }

    private fun onAutoDone(json: String) {
        if (finished) return
        val o = try { JSONObject(json) } catch (_: Exception) { JSONObject() }
        prefs.edit().putString("lastAuto", JSONObject().put("t", System.currentTimeMillis()).put("r", o).toString()).apply()
        when (o.optString("fail")) {
            "login" -> { finish("login", "e-Sushrut asked for a login. Open the app, log in once (save the login when asked), then it will run by itself."); return }
            "nolist" -> { finish("nolist", "The app does not have your patient list yet. Open the Dashboard tab once, then it will run by itself."); return }
            "none" -> { finish("none", "No patients were selected for the update."); return }
        }
        if (o.optBoolean("halt")) { finish("login", "e-Sushrut logged out during the run. Open the app and log in again."); return }
        newCount = o.optInt("new", 0)
        badCount = o.optInt("bad", 0)
        phase = 1
        web?.loadUrl("https://app.local/rounds.html?alerts=1")      // reads the stored reports and raises critical-result notifications
        h.postDelayed({ finish("ok", null) }, 3 * 60 * 1000L)       // safety net if the alert pass never reports back
    }

    private fun finish(kind: String, msg: String?) {
        if (finished) return
        finished = true
        h.removeCallbacksAndMessages(null)
        try { web?.stopLoading(); web?.destroy() } catch (_: Exception) {}
        web = null
        try {
            if (kind == "ok") {
                val t = if (newCount > 0) "Update: $newCount new report" + (if (newCount == 1) "" else "s") else "Update: nothing new"
                val txt = (if (newCount > 0) "Tap to send them to the dashboard. They are also in Rounds > What's new." else "You are up to date.") +
                    (if (badCount > 0) "\n$badCount patient(s) could not be checked — press Update now again." else "")
                Notif.post(ctx, Notif.CH_INFO, 2002, t, txt, "", newCount > 0)
            } else if (kind != "busy") {
                Notif.post(ctx, Notif.CH_INFO, 2003, "Update could not finish", msg ?: "")
            }
        } catch (_: Exception) {}
        svc.finishRun()
    }

    /** the same calls the app's own pages make (stored settings and PDFs) — without any screen */
    private inner class Bridge {
        @JavascriptInterface fun sGet(k: String): String = prefs.getString(k, "") ?: ""
        @JavascriptInterface fun sSet(k: String, v: String) { prefs.edit().putString(k, v).apply() }
        @JavascriptInterface fun sRemove(k: String) { prefs.edit().remove(k).apply() }
        @JavascriptInterface fun pdfPut(cr: String, key: String, b64: String) {
            val f = File(pdfDir(), "${safe(cr)}/${safe(key)}.pdf"); f.parentFile?.mkdirs(); f.writeBytes(Base64.decode(b64, Base64.DEFAULT))
        }
        @JavascriptInterface fun pdfKeys(cr: String): String {
            val a = org.json.JSONArray(); File(pdfDir(), safe(cr)).listFiles()?.forEach { a.put(it.name.removeSuffix(".pdf")) }; return a.toString()
        }
        @JavascriptInterface fun pdfList(): String {
            val a = org.json.JSONArray()
            pdfDir().listFiles()?.filter { it.isDirectory }?.forEach { d -> d.listFiles()?.filter { it.name.endsWith(".pdf") }?.forEach { f -> a.put(org.json.JSONArray().put(d.name).put(f.name.removeSuffix(".pdf"))) } }
            return a.toString()
        }
        @JavascriptInterface fun pdfGet(cr: String, key: String): String {
            val f = File(pdfDir(), "${safe(cr)}/${safe(key)}.pdf"); return if (f.exists()) Base64.encodeToString(f.readBytes(), Base64.NO_WRAP) else ""
        }
        @JavascriptInterface fun pdfClear() { pdfDir().deleteRecursively() }
        @JavascriptInterface fun saveFile(name: String, mime: String, b64: String, notify: Boolean): String = saveDownload(name, mime, Base64.decode(b64, Base64.DEFAULT))
        @JavascriptInterface fun shareFile(name: String, mime: String, b64: String): String = ""
        @JavascriptInterface fun openTool(url: String) {}
        @JavascriptInterface fun closeTool() {}
        @JavascriptInterface fun pushImport(b64: String, name: String): String = ""
        @JavascriptInterface fun runState(on: Boolean) {}
        @JavascriptInterface fun focusMe() {}
        @JavascriptInterface fun openCollector() {}
        @JavascriptInterface fun runAlerts() {}
        @JavascriptInterface fun credGet(): String = creds.get(curHost)
        @JavascriptInterface fun credOffer(u: String, p: String) {}
        @JavascriptInterface fun notifyAlert(title: String, text: String, cr: String) { Notif.post(ctx, Notif.CH_ALERT, 3000 + (title.hashCode() and 0xfffff), title, text, cr) }
        @JavascriptInterface fun autoDone(json: String) { h.post { onAutoDone(json) } }
        @JavascriptInterface fun bgAlertsDone() { h.post { finish("ok", null) } }
    }

    private fun saveDownload(name: String, mime: String, bytes: ByteArray): String {
        return try {
            val dir = name.substringBeforeLast('/', ""); val file = name.substringAfterLast('/')
            val rel = Environment.DIRECTORY_DOWNLOADS + (if (dir.isNotEmpty()) "/$dir" else "")
            val r = ctx.contentResolver
            try { r.delete(MediaStore.Downloads.EXTERNAL_CONTENT_URI, "${MediaStore.MediaColumns.DISPLAY_NAME}=? AND ${MediaStore.MediaColumns.RELATIVE_PATH}=?", arrayOf(file, "$rel/")) } catch (_: Exception) {}
            val cv = ContentValues().apply { put(MediaStore.MediaColumns.DISPLAY_NAME, file); put(MediaStore.MediaColumns.MIME_TYPE, mime); put(MediaStore.MediaColumns.RELATIVE_PATH, rel) }
            val uri = r.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv) ?: return "could not create the file"
            r.openOutputStream(uri)?.use { it.write(bytes) } ?: return "could not write the file"
            ""
        } catch (e: Exception) { e.message ?: e.toString() }
    }
}
