package org.picu.collector

import android.Manifest
import android.app.TimePickerDialog
import android.provider.Settings
import android.widget.TextView
import androidx.appcompat.widget.SwitchCompat
import android.annotation.SuppressLint
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Message
import android.provider.MediaStore
import android.text.InputType
import android.util.Base64
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.JsResult
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebResourceError
import android.widget.ProgressBar
import android.content.res.ColorStateList
import androidx.core.view.WindowCompat
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.PopupMenu
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.webkit.WebViewAssetLoader
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * One screen, three web views stacked on top of each other:
 *  - ESU      : the e-Sushrut site, with the collector panel injected (same code as the Chrome extension)
 *  - DASH     : your PICU dashboard (also receives the finished Excel and gives the patient list)
 *  - BUILDER  : the page that turns the stored PDFs into reports.xlsx / the PDF summary
 */
class MainActivity : AppCompatActivity() {
    companion object {
        const val ESU = 0
        const val DASH = 1
        const val BUILDER = 2
        const val ROUNDS = 3
        const val ESU_URL = "https://jipmer.e-sushrutnx.in/"
        const val DEFAULT_DASH = "https://picujipmerdashboard.netlify.app/"
    }

    private lateinit var prefs: SharedPreferences
    private lateinit var loader: WebViewAssetLoader
    private lateinit var esu: WebView
    private lateinit var dash: WebView
    private lateinit var builder: WebView
    private lateinit var rounds: WebView
    private lateinit var loadBar: ProgressBar
    private val tabs = arrayOfNulls<Button>(4)
    private var current = ESU
    private var returnTo = ESU
    private var shimJs = ""
    private var contentJs = ""
    private var dashJs = ""
    private var afJs = ""
    private lateinit var creds: Creds
    private lateinit var cache: WebCache
    private var lastOfflineToast = 0L
    private var builderBusy = false
    private var esuHost = ""
    private var dashHost = ""
    private var dashReady = false
    private var pendingImport: String? = null

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
    private fun asset(name: String) = assets.open(name).bufferedReader(Charsets.UTF_8).use { it.readText() }
    private fun safe(s: String) = s.replace(Regex("[^A-Za-z0-9_.-]+"), "_").trim('_').ifEmpty { "x" }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = getSharedPreferences("store", Context.MODE_PRIVATE)
        loader = WebViewAssetLoader.Builder()
            .setDomain("app.local")
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        shimJs = asset("shim.js")
        contentJs = asset("content.js")
        dashJs = asset("dashbridge.js")
        afJs = asset("autofill.js")
        creds = Creds(this)
        cache = WebCache(this)
        cache.onOffline = {
            val now = System.currentTimeMillis()
            if (now - lastOfflineToast > 60000) { lastOfflineToast = now; runOnUiThread { Toast.makeText(this, "Offline — showing the last saved dashboard", Toast.LENGTH_LONG).show() } }
        }
        Notif.ensure(this)
        AutoCollect.schedule(this)

        val api = Api()
        esu = makeWeb(ESU, api, "Native")
        builder = makeWeb(BUILDER, api, "Native")
        dash = makeWeb(DASH, DashApi(), "DashNative")
        rounds = makeWeb(ROUNDS, api, "Native")

        val frame = FrameLayout(this)
        for (w in listOf(esu, dash, builder, rounds)) frame.addView(w, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        loadBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100; progressTintList = ColorStateList.valueOf(Color.parseColor("#2563EB")); visibility = View.GONE
        }
        frame.addView(loadBar, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3), Gravity.TOP))

        val bar = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setBackgroundColor(Color.WHITE); gravity = Gravity.CENTER_VERTICAL }
        fun tabBtn(label: String, which: Int): Button = Button(this).apply {
            text = label; isAllCaps = false; textSize = 11.5f; setTextColor(Color.parseColor("#64748B")); setBackgroundColor(Color.TRANSPARENT)
            setPadding(0, dp(6), 0, dp(6)); minHeight = 0; minimumHeight = dp(52)
            setOnClickListener { show(which) }
        }
        tabs[DASH] = tabBtn("🏥\nDashboard", DASH)
        tabs[ROUNDS] = tabBtn("📋\nRounds", ROUNDS)
        tabs[ESU] = tabBtn("⬇️\nUpdate", ESU)
        tabs[BUILDER] = tabBtn("", BUILDER).also { it.visibility = View.GONE }   // never shown: exports run out of sight
        val menuBtn = Button(this).apply {
            text = "⋮"; textSize = 20f; setTextColor(Color.parseColor("#475569")); setBackgroundColor(Color.TRANSPARENT)
            setOnClickListener { showMenu(this) }
        }
        for (k in listOf(DASH, ROUNDS, ESU)) bar.addView(tabs[k], LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        bar.addView(menuBtn, LinearLayout.LayoutParams(dp(52), ViewGroup.LayoutParams.WRAP_CONTENT))
        val divider = View(this).apply { setBackgroundColor(Color.parseColor("#E2E8F0")) }

        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        root.addView(frame, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        root.addView(divider, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1)))
        root.addView(bar, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        setContentView(root)
        window.statusBarColor = Color.WHITE
        window.navigationBarColor = Color.WHITE
        WindowCompat.getInsetsController(window, window.decorView).apply { isAppearanceLightStatusBars = true; isAppearanceLightNavigationBars = true }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val w = web(current)
                if (current == BUILDER) show(returnTo) else if (w.canGoBack()) w.goBack() else if (current != DASH) show(DASH) else moveTaskToBack(true)
            }
        })

        if (Build.VERSION.SDK_INT >= 33) requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)

        show(if (prefs.getBoolean("setupSeen", false)) DASH else ROUNDS)
        prefs.edit().putBoolean("setupSeen", true).apply()
        esu.loadUrl(ESU_URL)
        dash.loadUrl(dashUrl())
        handleIntent(intent, true)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntent(intent, false)
    }

    /** a notification was tapped: open that patient's reports, or send the newly collected reports to the dashboard */
    private fun handleIntent(i: Intent?, cold: Boolean) {
        if (i == null) return
        if (i.getBooleanExtra("sendNew", false)) {
            i.removeExtra("sendNew")
            builder.loadUrl("https://app.local/builder.html?auto=1&inv=1&push=1&only=1")
            builderBusy = true
            Toast.makeText(this, "Sending the new reports to the dashboard…", Toast.LENGTH_SHORT).show()
            show(current)
            return
        }
        val cr = i.getStringExtra("cr") ?: ""
        if (cr.isNotEmpty()) {
            i.removeExtra("cr")
            show(ROUNDS)
            rounds.postDelayed({ rounds.evaluateJavascript("window.__roundsOpen&&window.__roundsOpen(${JSONObject.quote(cr)})", null) }, if (cold) 3000L else 0L)
        }
    }

    private fun dashUrl() = prefs.getString("dashUrl", DEFAULT_DASH) ?: DEFAULT_DASH
    private fun web(which: Int) = when (which) { ESU -> esu; DASH -> dash; ROUNDS -> rounds; else -> builder }

    private fun show(which: Int) {
        current = which
        if (which != BUILDER) returnTo = which
        for (i in 0..3) {
            val w = web(i)
            // the collector page stays "visible" (just underneath) while a run is going, so Android does not throttle or pause it
            w.visibility = if (i == which || (i == ESU && AutoCollect.fgRunning) || (i == BUILDER && builderBusy)) View.VISIBLE else View.INVISIBLE
            tabs[i]?.setBackgroundColor(if (i == which) Color.parseColor("#EFF6FF") else Color.TRANSPARENT)
            tabs[i]?.setTextColor(Color.parseColor(if (i == which) "#2563EB" else "#64748B"))
        }
        if (which == ROUNDS) rounds.evaluateJavascript("window.__roundsShown&&window.__roundsShown()", null)
        web(which).bringToFront()
        web(which).requestFocus()
    }

    /** while a collection runs, keep the collector page alive when the app goes to the background */
    private fun keepRunAlive() {
        if (!AutoCollect.fgRunning) return
        try { esu.onResume(); esu.resumeTimers() } catch (_: Exception) {}
    }
    override fun onPause() { super.onPause(); keepRunAlive() }
    override fun onStop() { super.onStop(); keepRunAlive() }

    private fun showMenu(anchor: View) {
        val m = PopupMenu(this, anchor)
        m.menu.add(0, 8, 0, "Setup checklist")
        m.menu.add(0, 7, 0, "Auto-update & alerts…")
        m.menu.add(0, 6, 0, "Saved logins…")
        m.menu.add(0, 2, 0, "Dashboard address…")
        m.menu.add(0, 3, 0, "Reports stored on this phone…")
        m.menu.add(0, 1, 0, "Reload this page")
        m.menu.add(0, 4, 0, "Open e-Sushrut")
        m.menu.add(0, 5, 0, "About")
        m.setOnMenuItemClickListener { item ->
            when (item.itemId) {
                1 -> web(current).reload()
                2 -> askDashUrl()
                3 -> storedInfo()
                6 -> savedLogins()
                7 -> autoDialog()
                8 -> { show(ROUNDS); rounds.evaluateJavascript("window.__roundsSetup&&window.__roundsSetup(true)", null) }
                4 -> { show(ESU); esu.loadUrl(ESU_URL) }
                5 -> AlertDialog.Builder(this).setTitle("PICU Dashboard").setMessage("Version ${BuildConfigVersion()}\n\nDashboard: your live PICU dashboard.\nRounds: each patient's lab reports, with abnormal values flagged.\nUpdate: gets new reports from e-Sushrut.\n\nPatient data stays on this phone and in your own dashboard database.").setPositiveButton("OK", null).show()
            }
            true
        }
        m.show()
    }

    private fun askDashUrl() {
        val input = EditText(this).apply { setText(dashUrl()); inputType = InputType.TYPE_TEXT_VARIATION_URI; setSingleLine(true) }
        AlertDialog.Builder(this).setTitle("Dashboard address").setView(input)
            .setPositiveButton("Save") { _, _ ->
                var u = input.text.toString().trim()
                if (u.isNotEmpty()) {
                    if (!u.startsWith("http")) u = "https://$u"
                    prefs.edit().putString("dashUrl", u).apply()
                    dashReady = false
                    dash.loadUrl(u)
                }
            }.setNegativeButton("Cancel", null).show()
    }

    private fun pdfDir() = File(filesDir, "pdfs")
    private fun BuildConfigVersion(): String = try { packageManager.getPackageInfo(packageName, 0).versionName ?: "" } catch (_: Exception) { "" }

    private fun storedInfo() {
        val n = pdfDir().walkTopDown().count { it.isFile }
        val p = pdfDir().listFiles()?.count { it.isDirectory } ?: 0
        AlertDialog.Builder(this).setTitle("Stored PDFs")
            .setMessage("$n PDF(s) from $p patient(s) are stored inside the app. The Excel / PDF summary is built from these.")
            .setPositiveButton("OK", null)
            .setNegativeButton("Delete all") { _, _ ->
                AlertDialog.Builder(this).setMessage("Delete all stored PDFs? (Copies in Downloads are not touched.)")
                    .setPositiveButton("Delete") { _, _ -> pdfDir().deleteRecursively() }
                    .setNegativeButton("Cancel", null).show()
            }.show()
    }

    /* ───────── web views ───────── */
    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    private fun makeWeb(kind: Int, api: Any, name: String): WebView {
        val w = WebView(this)
        val s = w.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.mediaPlaybackRequiresUserGesture = false      // lets the collector keep itself awake with a silent sound while it runs
        s.useWideViewPort = true
        s.loadWithOverviewMode = false
        s.setSupportZoom(true)
        s.builtInZoomControls = true
        s.displayZoomControls = false
        s.setSupportMultipleWindows(true)
        s.javaScriptCanOpenWindowsAutomatically = true
        s.allowFileAccess = false
        s.allowContentAccess = false
        s.userAgentString = s.userAgentString.replace("; wv", "")
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(w, true)
        w.addJavascriptInterface(api, name)
        w.webViewClient = Client(kind)
        w.webChromeClient = Chrome()
        w.setBackgroundColor(Color.WHITE)
        w.visibility = View.INVISIBLE
        if (kind == BUILDER) w.loadUrl("about:blank")
        if (kind == ROUNDS) w.loadUrl("https://app.local/rounds.html")
        return w
    }

    private inner class Client(val kind: Int) : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            loader.shouldInterceptRequest(request.url)?.let { return it }
            if (kind == DASH) {
                cache.extraHost = Uri.parse(dashUrl()).host ?: ""
                return cache.handle(request)
            }
            return null
        }

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = false

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame && kind == DASH) {
                dashReady = false
                val html = "<html><head><meta name='viewport' content='width=device-width,initial-scale=1'></head><body style='font-family:sans-serif;background:#f8fafc;color:#0f172a;text-align:center;padding:60px 24px'>" +
                    "<div style='font-size:48px'>📡</div><h2>Can't reach the dashboard</h2><p style='color:#64748b'>Check the internet connection, then try again.</p>" +
                    "<p><a href='${dashUrl()}' style='display:inline-block;background:#2563eb;color:#fff;text-decoration:none;font-weight:700;padding:14px 28px;border-radius:12px'>Try again</a></p></body></html>"
                view.loadDataWithBaseURL("https://app.local/offline", html, "text/html", "utf-8", null)
            }
        }

        override fun onPageFinished(view: WebView, url: String?) {
            val host = Uri.parse(url ?: "").host ?: ""
            if (kind == ESU && host.endsWith("e-sushrutnx.in")) {
                val viewport = "(function(){var m=document.querySelector('meta[name=viewport]');if(!m){m=document.createElement('meta');m.name='viewport';(document.head||document.documentElement).appendChild(m);}m.setAttribute('content','width=1000');})();"
                esuHost = host
                view.evaluateJavascript(viewport + "\n" + shimJs + "\n" + contentJs + "\n" + afJs, null)
            } else if (kind == DASH && host.isNotEmpty() && host != "app.local") {
                dashHost = host
                view.evaluateJavascript(dashJs + "\n" + afJs, null)
                dashReady = true
                pendingImport?.let { js -> pendingImport = null; view.postDelayed({ view.evaluateJavascript(js, null) }, 3000) }
            }
        }
    }

    private inner class Chrome : WebChromeClient() {
        override fun onProgressChanged(view: WebView?, newProgress: Int) {
            if (view === dash || view === rounds) {
                loadBar.progress = newProgress
                loadBar.visibility = if (newProgress < 100 && (current == DASH || current == ROUNDS)) View.VISIBLE else View.GONE
            }
        }

        // a report trying to open in a new window must not take the collector away from its page
        override fun onCreateWindow(view: WebView?, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message?): Boolean = false

        override fun onJsAlert(view: WebView?, url: String?, message: String?, result: JsResult): Boolean {
            AlertDialog.Builder(this@MainActivity).setMessage(message).setPositiveButton("OK") { _, _ -> result.confirm() }
                .setOnCancelListener { result.cancel() }.show()
            return true
        }

        override fun onJsConfirm(view: WebView?, url: String?, message: String?, result: JsResult): Boolean {
            AlertDialog.Builder(this@MainActivity).setMessage(message)
                .setPositiveButton("OK") { _, _ -> result.confirm() }
                .setNegativeButton("Cancel") { _, _ -> result.cancel() }
                .setOnCancelListener { result.cancel() }.show()
            return true
        }
    }

    /* ───────── what the pages can ask the app to do ───────── */
    private fun broadcast(key: String, valueJson: String) {
        val js = "window.__shimChanged&&window.__shimChanged(${JSONObject.quote(key)},${if (valueJson.isEmpty()) "null" else valueJson})"
        runOnUiThread { esu.evaluateJavascript(js, null); builder.evaluateJavascript(js, null) }
    }

    private fun setStore(key: String, json: String) { prefs.edit().putString(key, json).apply(); broadcast(key, json) }

    private fun saveToDownloads(name: String, mime: String, bytes: ByteArray): String {
        return try {
            val dir = name.substringBeforeLast('/', "")
            val file = name.substringAfterLast('/')
            val rel = Environment.DIRECTORY_DOWNLOADS + (if (dir.isNotEmpty()) "/$dir" else "")
            val resolver = contentResolver
            try {
                resolver.delete(MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    "${MediaStore.MediaColumns.DISPLAY_NAME}=? AND ${MediaStore.MediaColumns.RELATIVE_PATH}=?", arrayOf(file, "$rel/"))
            } catch (_: Exception) {}
            val cv = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, file)
                put(MediaStore.MediaColumns.MIME_TYPE, mime)
                put(MediaStore.MediaColumns.RELATIVE_PATH, rel)
            }
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv) ?: return "could not create the file"
            resolver.openOutputStream(uri)?.use { it.write(bytes) } ?: return "could not write the file"
            lastSaved = uri
            ""
        } catch (e: Exception) {
            e.message ?: e.toString()
        }
    }

    private var lastSaved: Uri? = null

    private inner class Api {
        @JavascriptInterface fun sGet(k: String): String = prefs.getString(k, "") ?: ""
        @JavascriptInterface fun sSet(k: String, v: String) { setStore(k, v) }
        @JavascriptInterface fun sRemove(k: String) { prefs.edit().remove(k).apply(); broadcast(k, "null") }

        @JavascriptInterface fun pdfPut(cr: String, key: String, b64: String) {
            val f = File(pdfDir(), "${safe(cr)}/${safe(key)}.pdf")
            f.parentFile?.mkdirs()
            f.writeBytes(Base64.decode(b64, Base64.DEFAULT))
        }

        @JavascriptInterface fun pdfKeys(cr: String): String {
            val a = JSONArray()
            File(pdfDir(), safe(cr)).listFiles()?.forEach { a.put(it.name.removeSuffix(".pdf")) }
            return a.toString()
        }

        @JavascriptInterface fun pdfList(): String {
            val a = JSONArray()
            pdfDir().listFiles()?.filter { it.isDirectory }?.forEach { d ->
                d.listFiles()?.filter { it.name.endsWith(".pdf") }?.forEach { f -> a.put(JSONArray().put(d.name).put(f.name.removeSuffix(".pdf")).put(f.lastModified())) }
            }
            return a.toString()
        }

        @JavascriptInterface fun pdfGet(cr: String, key: String): String {
            val f = File(pdfDir(), "${safe(cr)}/${safe(key)}.pdf")
            return if (f.exists()) Base64.encodeToString(f.readBytes(), Base64.NO_WRAP) else ""
        }

        @JavascriptInterface fun pdfClear() { pdfDir().deleteRecursively() }

        /** returns "" when saved, otherwise the error text */
        @JavascriptInterface fun saveFile(name: String, mime: String, b64: String, notify: Boolean): String {
            val err = saveToDownloads(name, mime, Base64.decode(b64, Base64.DEFAULT))
            if (err.isEmpty() && notify) runOnUiThread {
                Toast.makeText(this@MainActivity, "Saved to Downloads: ${name.substringAfterLast('/')}", Toast.LENGTH_LONG).show()
                lastSaved?.let { u ->
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(u, mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
                    } catch (_: Exception) {}
                }
            }
            return err
        }

        @JavascriptInterface fun openTool(url: String) {
            runOnUiThread {
                builder.loadUrl(url)
                if (url.contains("auto=1")) { builderBusy = true; show(current) }   // exports run out of sight; the result comes back as a message
                else show(BUILDER)
            }
        }

        @JavascriptInterface fun toast(msg: String) { runOnUiThread { Toast.makeText(this@MainActivity, msg, Toast.LENGTH_LONG).show() } }
        /** Update tab → "Export…": open the Export & send sheet on Rounds */
        @JavascriptInterface fun openExport() { runOnUiThread { show(ROUNDS); rounds.evaluateJavascript("window.__roundsExport&&window.__roundsExport()", null) } }
        @JavascriptInterface fun openRounds() { runOnUiThread { show(ROUNDS) } }

        /** first-run checklist: what is already set up */
        @JavascriptInterface fun setupStatus(): String {
            val nm = getSystemService(android.app.NotificationManager::class.java)
            val pm = getSystemService(android.os.PowerManager::class.java)
            return JSONObject()
                .put("login", creds.sites().any { it.first.endsWith("e-sushrutnx.in") })
                .put("notif", nm.areNotificationsEnabled())
                .put("battery", pm.isIgnoringBatteryOptimizations(packageName))
                .put("auto", AutoCollect.sp(this@MainActivity).getBoolean("autoOn", false)).toString()
        }
        @JavascriptInterface fun setupDo(what: String) {
            runOnUiThread {
                try {
                    when (what) {
                        "login" -> { show(ESU); Toast.makeText(this@MainActivity, "Sign in to e-Sushrut, then tap “Save” when asked", Toast.LENGTH_LONG).show() }
                        "dash" -> show(DASH)
                        "notif" -> startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
                        "battery" -> startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
                        "auto" -> autoDialog()
                    }
                } catch (_: Exception) {}
            }
        }

        @JavascriptInterface fun closeTool() {
            runOnUiThread {
                builderBusy = false
                if (current == BUILDER) show(returnTo) else show(current)
                builder.loadUrl("about:blank")
            }
        }

        /** hands a finished reports.xlsx to the dashboard page; "" when sent */
        @JavascriptInterface fun pushImport(b64: String, name: String): String {
            val js = "window.postMessage({type:'picu-import-v1',b64:${JSONObject.quote(b64)},name:${JSONObject.quote(name)}},location.origin);"
            runOnUiThread {
                returnTo = DASH
                if (dashReady) dash.evaluateJavascript(js, null) else { pendingImport = js; dash.loadUrl(dashUrl()) }
                builderBusy = false
                show(DASH)
                builder.loadUrl("about:blank")
            }
            return ""
        }

        @JavascriptInterface fun runState(on: Boolean) {
            AutoCollect.fgRunning = on
            runOnUiThread {
                if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                try {
                    if (on) startForegroundService(Intent(this@MainActivity, CollectorService::class.java))
                    else stopService(Intent(this@MainActivity, CollectorService::class.java))
                } catch (_: Exception) {}
                if (!on) {
                    show(current)                                   // the collector page may go back to being hidden
                    rounds.evaluateJavascript("window.__roundsRefresh&&window.__roundsRefresh()", null)   // pick up everything just collected
                }
            }
        }

        /** progress of the running collection, shown in the notification */
        @JavascriptInterface fun runProgress(pct: Int, text: String) { CollectorService.update(this@MainActivity, pct, text) }

        @JavascriptInterface fun focusMe() { runOnUiThread { if (current != BUILDER) show(ESU) } }
        @JavascriptInterface fun openCollector() { runOnUiThread { show(ESU) } }
        @JavascriptInterface fun credGet(): String = creds.get(esuHost)
        @JavascriptInterface fun credOffer(u: String, p: String) { offerSave(esuHost, u, p) }

        /** the collector finished a run in the app: check the new results for critical findings */
        @JavascriptInterface fun runAlerts() { runOnUiThread { rounds.evaluateJavascript("window.__roundsAlerts&&window.__roundsAlerts()", null) } }
        /** the collector's Daily update finished in the app: show what is new on the Rounds page */
        @JavascriptInterface fun dailyDone(n: Int, bad: Int) { runOnUiThread { show(ROUNDS); rounds.evaluateJavascript("window.__roundsDaily&&window.__roundsDaily($n,$bad)", null) } }
        @JavascriptInterface fun notifyAlert(title: String, text: String, cr: String) { Notif.post(this@MainActivity, Notif.CH_ALERT, 3000 + (title.hashCode() and 0xfffff), title, text, cr) }
        /** Rounds asked for one report to be fetched again from e-Sushrut: switch to the Collect tab and let the collector do it */
        @JavascriptInterface fun refetch(cr: String, key: String) {
            runOnUiThread {
                show(ESU)
                val js = "(window.__cultureCollectorApi&&window.__cultureCollectorApi.fetchOne)?(window.__cultureCollectorApi.fetchOne(" + JSONObject.quote(cr) + "," + JSONObject.quote(key) + "),'ok'):'no'"
                esu.evaluateJavascript(js) { r ->
                    if (r == null || !r.contains("ok")) Toast.makeText(this@MainActivity, "e-Sushrut is not ready - wait for the page to load (and log in), then try again", Toast.LENGTH_LONG).show()
                }
            }
        }

        /** the collector finished fetching one report again */
        @JavascriptInterface fun reportFetched(cr: String, key: String, ok: Boolean, err: String) {
            runOnUiThread {
                if (ok) {
                    show(ROUNDS)
                    val f = File(pdfDir(), "${safe(cr)}/${safe(key)}.pdf")
                    if (f.exists()) saveFile("esushrut_reports/$cr/$key.pdf", "application/pdf", Base64.encodeToString(f.readBytes(), Base64.NO_WRAP), true)
                } else {
                    Toast.makeText(this@MainActivity, "Could not re-download: $err", Toast.LENGTH_LONG).show()
                }
            }
        }
        @JavascriptInterface fun autoDone(json: String) {}
        @JavascriptInterface fun bgAlertsDone() {}

        /** saves the PDF and opens the phone's share sheet; "" when done */
        @JavascriptInterface fun shareFile(name: String, mime: String, b64: String): String {
            val err = saveToDownloads(name, mime, Base64.decode(b64, Base64.DEFAULT))
            if (err.isEmpty()) runOnUiThread {
                lastSaved?.let { u ->
                    try {
                        val send = Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, u)
                            .putExtra(Intent.EXTRA_SUBJECT, name.substringAfterLast('/')).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        startActivity(Intent.createChooser(send, "Share flowsheet"))
                    } catch (_: Exception) {}
                }
            }
            return err
        }
    }

    private fun offerSave(host: String, u: String, p: String) {
        if (host.isEmpty() || p.isEmpty()) return
        runOnUiThread {
            val who = if (u.isNotEmpty()) "\nUsername: $u" else ""
            AlertDialog.Builder(this).setTitle("Save this login?")
                .setMessage("$host$who\n\nIt is stored encrypted on this phone only, and filled in for you next time.")
                .setPositiveButton("Save") { _, _ -> creds.put(host, u, p); Toast.makeText(this, "Login saved", Toast.LENGTH_SHORT).show() }
                .setNegativeButton("Not now", null).show()
        }
    }

    private fun autoDialog() {
        val sp = AutoCollect.sp(this)
        var hh = AutoCollect.hour(this); var mm = AutoCollect.minute(this)
        val lay = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(22), dp(10), dp(22), 0) }
        val sw = SwitchCompat(this).apply { text = "Update reports automatically every day"; isChecked = sp.getBoolean("autoOn", false); textSize = 15f }
        val timeBtn = Button(this).apply {
            isAllCaps = false; text = "⏰  Time: " + String.format("%02d:%02d", hh, mm)
            setOnClickListener { TimePickerDialog(this@MainActivity, { _, h2, m2 -> hh = h2; mm = m2; text = "⏰  Time: " + String.format("%02d:%02d", hh, mm) }, hh, mm, false).show() }
        }
        val swAlert = SwitchCompat(this).apply { text = "Notify me about critical results"; isChecked = (prefs.getString("alertsOn", "true") ?: "true") != "false"; textSize = 15f }
        val note = TextView(this).apply {
            text = "Updates by itself in the background at this time, adds only the reports you do not have yet for admitted patients, then notifies you. " +
                "It needs your e-Sushrut login saved (menu > Saved logins) and the Dashboard tab opened at least once. " +
                "A small alarm icon shows in the status bar while it is scheduled. For reliable timing set this app's battery use to Unrestricted."
            textSize = 12.5f; setTextColor(Color.parseColor("#64748B")); setPadding(0, dp(10), 0, dp(6))
        }
        val bat = Button(this).apply { isAllCaps = false; text = "🔋 Battery settings"; setOnClickListener { try { startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) } catch (_: Exception) {} } }
        val now = Button(this).apply {
            isAllCaps = false; text = "▶ Update in the background now"
            setOnClickListener {
                try { startForegroundService(Intent(this@MainActivity, CollectorService::class.java).setAction(AutoCollect.ACTION)); Toast.makeText(this@MainActivity, "Started — you will get a notification when it finishes", Toast.LENGTH_LONG).show() }
                catch (e: Exception) { Toast.makeText(this@MainActivity, "Could not start: " + (e.message ?: ""), Toast.LENGTH_LONG).show() }
            }
        }
        val last = try { JSONObject(prefs.getString("lastAuto", "") ?: "") } catch (_: Exception) { null }
        val lastTxt = TextView(this).apply {
            textSize = 12.5f; setTextColor(Color.parseColor("#475569")); setPadding(0, dp(6), 0, 0)
            text = if (last == null) "Last automatic run: none yet" else "Last automatic run: " + java.text.SimpleDateFormat("dd-MM HH:mm", java.util.Locale.getDefault()).format(java.util.Date(last.optLong("t"))) + " · " + (last.optJSONObject("r")?.optInt("new", 0) ?: 0) + " new"
        }
        for (v in listOf<View>(sw, timeBtn, swAlert, note, bat, now, lastTxt)) lay.addView(v)
        AlertDialog.Builder(this).setTitle("Auto-update & alerts").setView(lay)
            .setPositiveButton("Save") { _, _ ->
                sp.edit().putBoolean("autoOn", sw.isChecked).putInt("autoH", hh).putInt("autoM", mm).apply()
                setStore("alertsOn", if (swAlert.isChecked) "true" else "false")
                AutoCollect.schedule(this)
                Toast.makeText(this, if (sw.isChecked) "Auto-update set for " + AutoCollect.nextText(this) + " every day" else "Auto-update is off", Toast.LENGTH_LONG).show()
            }.setNegativeButton("Cancel", null).show()
    }

    private fun savedLogins() {
        val list = creds.sites()
        if (list.isEmpty()) {
            AlertDialog.Builder(this).setTitle("Saved logins").setMessage("Nothing saved yet. Log in to e-Sushrut or the dashboard and the app will offer to remember it.").setPositiveButton("OK", null).show()
            return
        }
        val labels = list.map { (s, u) -> if (u.isNotEmpty()) "$s\n$u" else s }.toTypedArray()
        AlertDialog.Builder(this).setTitle("Saved logins — tap one to forget it")
            .setItems(labels) { _, i ->
                AlertDialog.Builder(this).setMessage("Forget the saved login for ${list[i].first}?")
                    .setPositiveButton("Forget") { _, _ -> creds.forget(list[i].first); Toast.makeText(this, "Forgotten", Toast.LENGTH_SHORT).show() }
                    .setNegativeButton("Cancel", null).show()
            }.setPositiveButton("Close", null).show()
    }

    private inner class DashApi {
        @JavascriptInterface fun credGet(): String = creds.get(dashHost)
        @JavascriptInterface fun credOffer(u: String, p: String) { offerSave(dashHost, u, p) }

        /** the dashboard's menu opens the Rounds tab (optionally straight at one patient, by CR number) */
        @JavascriptInterface fun openRounds(cr: String) {
            runOnUiThread {
                show(ROUNDS)
                if (cr.isNotEmpty()) rounds.evaluateJavascript("window.__roundsOpen&&window.__roundsOpen(${JSONObject.quote(cr)})", null)
            }
        }

        @JavascriptInterface fun openCollector() { runOnUiThread { show(ESU) } }

        @JavascriptInterface fun patients(json: String) {
            try {
                val o = JSONObject(json)
                val w = JSONObject()
                w.put("t", System.currentTimeMillis())
                w.put("act", o.optJSONArray("act") ?: JSONArray())
                w.put("dis", o.optJSONArray("dis") ?: JSONArray())
                setStore("dashPatients", w.toString())
            } catch (_: Exception) {}
        }
    }
}
