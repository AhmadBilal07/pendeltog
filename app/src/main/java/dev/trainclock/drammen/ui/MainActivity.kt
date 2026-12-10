package dev.trainclock.drammen.ui

import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Color
import android.os.Bundle
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.view.HapticFeedbackConstants
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.viewModels
import androidx.core.content.ContextCompat
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import dev.trainclock.drammen.container
import dev.trainclock.drammen.settings.AppSettings
import java.io.ByteArrayInputStream
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.launch

/**
 * Always-on landscape display. Hosts the approved scene (bundled HTML/SVG, rendered by
 * WebView from app assets only) and feeds it state from [DisplayViewModel] once per second.
 */
class MainActivity : ComponentActivity() {
    private val vm: DisplayViewModel by viewModels { container.viewModelFactory }
    private lateinit var webView: WebView
    private var pageReady = false
    private var previewMode = false
    private var contentShown = false
    private val createdAt = SystemClock.elapsedRealtime()

    private val clockReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = vm.onClockChanged()
    }

    private val backCallback = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() {
            if (previewMode) setPreview(false) else vm.closeBoard()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        // Hold the splash until the page reports that real content is painted (or a few seconds, so it can never hang).
        installSplashScreen().setKeepOnScreenCondition { !contentShown && SystemClock.elapsedRealtime() - createdAt < SPLASH_MAX_MS }
        super.onCreate(savedInstanceState)
        window.setBackgroundDrawableResource(android.R.color.black)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }

        webView = WebView(this).apply {
            setBackgroundColor(Color.BLACK)
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
            settings.apply {
                javaScriptEnabled = true
                allowFileAccess = false
                allowContentAccess = false
                domStorageEnabled = false
                setSupportZoom(false)
                builtInZoomControls = false
                setGeolocationEnabled(false)
                mediaPlaybackRequiresUserGesture = true
                offscreenPreRaster = false
            }
        }
        val assets = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                assets.shouldInterceptRequest(request.url)
                    // Block anything that is not a bundled asset: no network from the page.
                    ?: WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", emptyMap(), ByteArrayInputStream(ByteArray(0)))
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                pageReady = false
            }

            /** The renderer process crashed or was killed (low memory): rebuild the screen instead of dying with it. */
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                Log.e(TAG, "WebView renderer gone (crashed=${detail.didCrash()}); recreating the display")
                pageReady = false
                recreate()
                return true
            }
        }
        installBridge()
        setContentView(webView)
        webView.loadUrl(DISPLAY_URL)

        onBackPressedDispatcher.addCallback(this, backCallback)
        previewMode = intent.getBooleanExtra(EXTRA_PREVIEW, false)

        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                launch { vm.displayJson.filterNotNull().collect { push(it) } }
                launch { vm.settings.filterNotNull().collect { applyWindow(it) } }
                launch { vm.dimmed.collect { applyBrightness(it) } }
                launch { vm.boardOpen.collect { backCallback.isEnabled = it || previewMode } }
            }
        }
    }

    /** JS -> native. Prefer the origin-restricted WebMessageListener; fall back to @JavascriptInterface. */
    @SuppressLint("JavascriptInterface", "AddJavascriptInterface")
    private fun installBridge() {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(webView, "TrainClockNative", setOf(ORIGIN)) { _, message, sourceOrigin, isMainFrame, _ ->
                if (isMainFrame && sourceOrigin.toString() == ORIGIN) onBridge(message.data.orEmpty())
            }
        } else {
            webView.addJavascriptInterface(object {
                @JavascriptInterface fun onCardTapped() = post("onCardTapped")
                @JavascriptInterface fun onBoardClose() = post("onBoardClose")
                @JavascriptInterface fun onBoardInteraction() = post("onBoardInteraction")
                @JavascriptInterface fun openSettings() = post("openSettings")
                @JavascriptInterface fun exitPreview() = post("exitPreview")
                @JavascriptInterface fun ready() = post("ready")
                @JavascriptInterface fun painted() = post("painted")
                private fun post(m: String) { webView.post { onBridge(m) } }
            }, "TrainClockNative")
        }
    }

    private fun onBridge(message: String) {
        when (message) {
            "painted" -> contentShown = true // the page has drawn real content: let the splash go
            "ready" -> {
                pageReady = true
                if (previewMode) setPreview(true)
                vm.displayJson.value?.let(::push)
            }
            "onCardTapped" -> if (vm.boardOpen.value) vm.closeBoard() else vm.openBoard()
            "onBoardClose" -> vm.closeBoard()
            "onBoardInteraction" -> vm.extendBoard()
            "openSettings" -> {
                webView.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
                startActivity(Intent(this, SettingsActivity::class.java))
            }
            "exitPreview" -> setPreview(false)
        }
    }

    private fun push(json: String) {
        if (!pageReady || previewMode) return
        // json is produced by kotlinx.serialization: a valid JS object literal, no HTML.
        webView.evaluateJavascript("window.TrainClock&&TrainClock.apply($json)", null)
    }

    private fun setPreview(on: Boolean) {
        previewMode = on
        backCallback.isEnabled = on || vm.boardOpen.value
        if (pageReady) webView.evaluateJavascript("TrainClock.setMode('${if (on) "preview" else "display"}')", null)
        if (!on) vm.displayJson.value?.let(::push)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.getBooleanExtra(EXTRA_PREVIEW, false)) setPreview(true)
    }

    private fun applyWindow(s: AppSettings) {
        if (s.keepScreenOn) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    private fun applyBrightness(dim: Boolean) {
        window.attributes = window.attributes.apply {
            screenBrightness = if (dim) 0.08f else WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
        }
    }

    override fun onStart() {
        super.onStart()
        webView.onResume()
        webView.resumeTimers()
        vm.setActive(true, reducedMotion = Settings.Global.getFloat(contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f)
        ContextCompat.registerReceiver(this, clockReceiver, IntentFilter().apply {
            addAction(Intent.ACTION_TIME_CHANGED)
            addAction(Intent.ACTION_TIMEZONE_CHANGED)
            addAction(Intent.ACTION_DATE_CHANGED)
        }, ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    override fun onResume() {
        super.onResume()
        WindowInsetsControllerCompat(window, window.decorView).hide(WindowInsetsCompat.Type.systemBars())
    }

    override fun onStop() {
        // Only when the display is really hidden (not on a transient focus loss such as the notification shade).
        webView.onPause()
        webView.pauseTimers()
        vm.setActive(false) // no polling while the screen is off or the app is in the background
        runCatching { unregisterReceiver(clockReceiver) }
        super.onStop()
    }

    override fun onDestroy() {
        (webView.parent as? ViewGroup)?.removeView(webView)
        webView.stopLoading()
        webView.destroy()
        super.onDestroy()
    }

    companion object {
        const val EXTRA_PREVIEW = "preview"
        private const val TAG = "TrainClock"
        private const val SPLASH_MAX_MS = 4_000L
        private const val ORIGIN = "https://appassets.androidplatform.net"
        private const val DISPLAY_URL = "$ORIGIN/assets/display/index.html"
    }
}
