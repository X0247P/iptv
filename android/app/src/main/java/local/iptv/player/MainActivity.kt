package local.iptv.player

import android.annotation.SuppressLint
import android.app.Activity
import android.app.UiModeManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import android.window.OnBackInvokedDispatcher
import org.json.JSONObject
import org.videolan.libvlc.util.VLCVideoLayout
import java.net.URL

/** Ein Fenster mit zwei Lagen: das Videobild und die durchsichtige Webansicht mit der Oberfläche. */
class MainActivity : Activity() {
    private lateinit var root: FrameLayout
    private lateinit var video: VLCVideoLayout
    private lateinit var web: WebView
    private lateinit var engine: Engine
    private lateinit var gate: Gate
    private lateinit var vault: Vault
    private lateinit var device: String
    private val sound by lazy { getSystemService(Context.AUDIO_SERVICE) as AudioManager }
    private var cinema = false
    private var usable = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        device = when {
            isTelevision() -> "tv"
            resources.configuration.smallestScreenWidthDp >= 600 -> "tablet"
            else -> "phone"
        }
        if (device == "phone") requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        root = FrameLayout(this).apply { setBackgroundColor(getColor(R.color.navy)) }
        setContentView(root)
        fitSystemBars()

        val engineVersion = webViewVersion()
        if (engineVersion < OLDEST_WEBVIEW) return explain(engineVersion)

        gate = Gate(applicationContext)
        vault = Vault(this)
        video = VLCVideoLayout(this).apply {
            setBackgroundColor(Color.BLACK)
            setOnClickListener { tell("tap") }
        }
        engine = Engine(applicationContext, video, ::onEngine)
        web = createWebView()
        root.addView(video, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        root.addView(web, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        usable = true

        if (Build.VERSION.SDK_INT >= 33) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { tell("back") }
        }
        registerNoisy()
        web.loadUrl("https://${Gate.HOST}/index-web.html")
        web.requestFocus()
        engine.warmUp()
    }

    private fun isTelevision(): Boolean =
        (getSystemService(Context.UI_MODE_SERVICE) as UiModeManager).currentModeType == Configuration.UI_MODE_TYPE_TELEVISION ||
            packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)

    /* ---------- Webansicht ---------- */

    private fun webViewVersion(): Int = runCatching {
        WebSettings.getDefaultUserAgent(this).substringAfter("Chrome/").substringBefore('.').toInt()
    }.getOrDefault(0)

    private fun explain(version: Int) {
        root.addView(TextView(this).apply {
            text = "Die Systemkomponente „Android System WebView“ ist zu alt (Version $version, nötig ist $OLDEST_WEBVIEW). Aktualisiere sie im App-Store deines Geräts und starte IPTV dann neu."
            textSize = 18f
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
            setPadding(64, 64, 64, 64)
        }, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    }

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    private fun createWebView() = WebView(this).apply {
        setBackgroundColor(Color.TRANSPARENT)
        overScrollMode = View.OVER_SCROLL_NEVER
        isVerticalScrollBarEnabled = false
        isHorizontalScrollBarEnabled = false
        settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            setSupportZoom(false)
            textZoom = 100
            useWideViewPort = true
            loadWithOverviewMode = true
        }
        webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) = gate.answer(request)
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = request.url.host != Gate.HOST
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                // Das System hat die Webansicht beendet, meist aus Speichermangel. Neu aufbauen statt abstürzen.
                root.removeView(view)
                view.destroy()
                recreate()
                return true
            }
        }
        addJavascriptInterface(Bridge(), "Native")
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)
    }

    private fun tell(event: String, data: Any? = null) {
        if (!usable) return
        val value = when (data) {
            null -> "null"
            is JSONObject -> data.toString()
            else -> JSONObject.quote(data.toString())
        }
        web.evaluateJavascript("window.__event && window.__event('$event', $value)", null)
    }

    private fun onEngine(event: String, data: JSONObject) {
        if (event == "paused" && !data.getBoolean("value")) requestSound()
        tell(event, data)
    }

    /** Aufrufbar aus platform.js. Es wird nur die eigene, mitgelieferte Seite geladen. */
    @Suppress("unused")
    private inner class Bridge {
        @JavascriptInterface fun info(): String = JSONObject().put("device", device).put("version", BuildConfig.VERSION_NAME).toString()
        @JavascriptInterface fun allow(host: String) = gate.allow(host)
        @JavascriptInterface fun request(id: Int, url: String, probe: Boolean) = gate.request(id, url, probe) { runOnUiThread { tell("answer", it) } }
        @JavascriptInterface fun cancel(id: Int) = gate.cancel(id)
        @JavascriptInterface fun contacts(): String = gate.contacts()
        @JavascriptInterface fun setUserAgent(value: String) { gate.userAgent = value }
        @JavascriptInterface fun loadSecret(): String = vault.load()
        @JavascriptInterface fun saveSecret(value: String): Boolean = vault.save(value)
        @JavascriptInterface fun clearSecret() { vault.clear(); gate.reset() }

        @JavascriptInterface fun load(json: String) {
            val r = JSONObject(json)
            val request = Engine.Request(
                r.getString("url"), r.getDouble("start"), r.getInt("ticket"), r.getBoolean("live"),
                r.getBoolean("hwdec"), r.getString("language"), r.getString("userAgent"),
            )
            gate.record(Gate.hostOf(URL(request.url)), "Wiedergabe")
            runOnUiThread { engine.load(request) }
        }
        @JavascriptInterface fun stop() = runOnUiThread { engine.stop() }
        @JavascriptInterface fun pause(paused: Boolean) = runOnUiThread { engine.pause(paused) }
        @JavascriptInterface fun seek(seconds: Double) = runOnUiThread { engine.seek(seconds) }
        @JavascriptInterface fun audio(id: Int) = runOnUiThread { engine.audio(id) }
        @JavascriptInterface fun subtitle(id: Int) = runOnUiThread { engine.subtitle(id) }
        @JavascriptInterface fun arrange(json: String) = runOnUiThread { arrange(JSONObject(json)) }
        @JavascriptInterface fun showKeyboard() = web.postDelayed({
            (getSystemService(INPUT_METHOD_SERVICE) as InputMethodManager).showSoftInput(web, 0)
        }, 120).let {}
        @JavascriptInterface fun exit() = runOnUiThread { finish() }
    }

    /* ---------- Anordnung ---------- */

    private fun arrange(layout: JSONObject) {
        val full = layout.getBoolean("full")
        root.keepScreenOn = layout.getBoolean("playing")
        if (full != cinema) {
            cinema = full
            root.setBackgroundColor(if (full) Color.BLACK else getColor(R.color.navy))
            if (device == "phone") {
                requestedOrientation = if (full) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            }
            hideSystemBars(full)
            root.requestApplyInsets()
        }
        val scale = web.width / layout.getDouble("page").coerceAtLeast(1.0)
        fun px(name: String) = Math.round(layout.getDouble(name) * scale).toInt()
        video.layoutParams = if (full) FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT)
        else FrameLayout.LayoutParams(px("width"), px("height")).apply { leftMargin = px("x"); topMargin = px("y") }
        (if (layout.getBoolean("front")) video else web).bringToFront()
    }

    @Suppress("DEPRECATION")
    private fun fitSystemBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false)
            window.attributes = window.attributes.apply { layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS }
        } else window.decorView.systemUiVisibility = EDGE_TO_EDGE
        root.setOnApplyWindowInsetsListener { view, insets ->
            if (cinema) view.setPadding(0, 0, 0, 0)
            else if (Build.VERSION.SDK_INT >= 30) {
                val i = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                view.setPadding(i.left, i.top, i.right, i.bottom)
            } else view.setPadding(insets.systemWindowInsetLeft, insets.systemWindowInsetTop, insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
            if (Build.VERSION.SDK_INT >= 30) WindowInsets.CONSUMED else insets.consumeSystemWindowInsets()
        }
    }

    @Suppress("DEPRECATION")
    private fun hideSystemBars(hide: Boolean) {
        if (Build.VERSION.SDK_INT >= 30) {
            val controller = window.insetsController ?: return
            controller.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            if (hide) controller.hide(WindowInsets.Type.systemBars()) else controller.show(WindowInsets.Type.systemBars())
        } else window.decorView.systemUiVisibility = if (hide) {
            EDGE_TO_EDGE or View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        } else EDGE_TO_EDGE
    }

    /* ---------- Tasten, Ton, Lebenszyklus ---------- */

    @SuppressLint("GestureBackNavigation") // ab Android 13 übernimmt der Callback in onCreate
    @Deprecated("Nur für Geräte vor Android 13")
    override fun onBackPressed() = if (usable) tell("back") else finish()

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val action = when (event.keyCode) {
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE, KeyEvent.KEYCODE_HEADSETHOOK -> "pause"
            KeyEvent.KEYCODE_MEDIA_NEXT, KeyEvent.KEYCODE_CHANNEL_UP -> "next"
            KeyEvent.KEYCODE_MEDIA_PREVIOUS, KeyEvent.KEYCODE_CHANNEL_DOWN -> "prev"
            KeyEvent.KEYCODE_MEDIA_STOP -> "back"
            else -> return super.dispatchKeyEvent(event)
        }
        if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) tell("key", action)
        return true
    }

    private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
        if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) engine.pause(true)
    }

    @Suppress("DEPRECATION")
    private fun requestSound() {
        sound.requestAudioFocus(focusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
    }

    @Suppress("DEPRECATION")
    private fun returnSound() {
        sound.abandonAudioFocus(focusListener)
    }

    /** Kopfhörer gezogen: nicht plötzlich über den Lautsprecher weiterspielen. */
    private val noisy = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = engine.pause(true)
    }

    private fun registerNoisy() {
        val filter = IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY)
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(noisy, filter, RECEIVER_NOT_EXPORTED) else registerReceiver(noisy, filter)
    }

    override fun onStart() {
        super.onStart()
        if (usable) {
            web.onResume()
            tell("resume")
        }
    }

    override fun onStop() {
        if (usable) {
            tell("suspend")
            engine.stop()
            returnSound()
        }
        super.onStop()
    }

    override fun onDestroy() {
        if (usable) {
            usable = false
            unregisterReceiver(noisy)
            engine.release()
            root.removeAllViews()
            web.destroy()
        }
        super.onDestroy()
    }

    private companion object {
        const val OLDEST_WEBVIEW = 89

        @Suppress("DEPRECATION")
        const val EDGE_TO_EDGE = View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
    }
}
