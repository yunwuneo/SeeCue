package com.newmeet.socialcollector

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.ActivityResult
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.ScriptHandler
import androidx.webkit.UserAgentMetadata
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONObject
import java.util.Locale
import java.util.UUID

@InvokeArg
class StartSessionArgs {
    lateinit var jobId: String
    lateinit var platform: String
    lateinit var url: String
    var allowedHosts: List<String> = emptyList()
    var debugVisible: Boolean = false
}

@InvokeArg
class OpenVisibleArgs {
    lateinit var jobId: String
    var title: String? = null
}

@InvokeArg
class JobIdArgs {
    lateinit var jobId: String
}

@InvokeArg
class GetCookiesArgs {
    lateinit var url: String
}

@InvokeArg
class ClearSessionArgs {
    var platform: String? = null
}

@InvokeArg
class OpenLoginArgs {
    lateinit var platform: String
}

@InvokeArg
class SaveBackupFileArgs {
    lateinit var filename: String
    lateinit var dataBase64: String
    var mimeType: String? = null
}

private data class ActiveSession(
    val jobId: String,
    val platform: String,
    val nonce: String,
    val allowedHosts: List<String>,
    val windowVisible: Boolean = false,
    val mode: String = "collect",
    val rewrittenTargets: MutableSet<String> = mutableSetOf(),
    var rewriteCount: Int = 0
)

@TauriPlugin
class SocialCollectorPlugin(private val activity: Activity) : Plugin(activity) {
    private val mainHandler = Handler(Looper.getMainLooper())

    private var tauriWebView: WebView? = null
    private var collectorWebView: WebView? = null
    private var offscreenContainer: FrameLayout? = null
    private var modalOverlay: LinearLayout? = null
    private var modalBody: FrameLayout? = null
    private var modalTitleView: TextView? = null
    private var modalCloseBtn: TextView? = null
    private var modalDoneBtn: TextView? = null
    private var modalProgressBar: ProgressBar? = null
    private var modalHintBar: LinearLayout? = null
    private var modalHintDot: View? = null
    private var modalHintText: TextView? = null
    private var documentStartHandler: ScriptHandler? = null
    private var loginPollRunnable: Runnable? = null

    @Volatile
    private var activeSession: ActiveSession? = null

    private val pendingBackupLock = Any()
    @Volatile
    private var pendingBackupBytes: ByteArray? = null

    private var backCallback: OnBackPressedCallback? = null

    companion object {
        private val CANONICAL_PLATFORM_HOSTS: Map<String, List<String>> = mapOf(
            "douyin" to listOf("douyin.com", "iesdouyin.com", "v.douyin.com"),
            "xiaohongshu" to listOf("xiaohongshu.com", "xhslink.com"),
            "weibo" to listOf(
                "weibo.com",
                "weibo.cn",
                "m.weibo.cn",
                "passport.weibo.com",
                "login.sina.com.cn",
                "passport.sina.com.cn",
                "t.cn"
            )
        )

        private val ALL_CANONICAL_COOKIE_HOSTS: List<String> =
            CANONICAL_PLATFORM_HOSTS.values.flatten().distinct() +
                listOf(
                    "douyinpic.com",
                    "douyinvod.com",
                    "douyincdn.com",
                    "byteimg.com",
                    "pstatp.com",
                    "snssdk.com",
                    "amemv.com",
                    "toutiaoimg.com",
                    "toutiaovod.com",
                    "ibytedtos.com",
                    "bytecdn.cn",
                    "zjcdn.com",
                    "bytevcloudapi.com",
                    "ixigua.com",
                    "volccdn.com",
                    "xhscdn.com",
                    "sinaimg.cn",
                    "weibocdn.com",
                    "miaopai.com"
                )
    }

    override fun load(webView: WebView) {
        super.load(webView)
        tauriWebView = webView
        mainHandler.post { installBackHandler() }
    }

    override fun onDestroy(activity: AppCompatActivity) {
        mainHandler.removeCallbacksAndMessages(null)
        synchronized(pendingBackupLock) {
            pendingBackupBytes = null
        }
        val teardown = Runnable {
            backCallback?.remove()
            backCallback = null
            tauriWebView = null
            destroyCollectorWebViewLocked()
        }
        if (Looper.myLooper() == Looper.getMainLooper()) {
            teardown.run()
        } else {
            activity.runOnUiThread(teardown)
        }
        super.onDestroy(activity)
    }

    private fun installBackHandler() {
        val componentActivity = activity as? ComponentActivity ?: return
        if (backCallback != null) return

        val callback = object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val session = activeSession
                if (session != null && session.windowVisible) {
                    if (session.mode == "login") {
                        finishLoginSessionLocked(session.platform)
                    } else {
                        hideVisibleInternal()
                        emitModalAction(session.jobId, "closed")
                    }
                    return
                }
                val mainWv = tauriWebView
                if (mainWv != null) {
                    mainWv.evaluateJavascript(
                        "(function(){try{return !!(window.__newMeetHandleBack && window.__newMeetHandleBack());}catch(e){return false;}})()"
                    ) { result ->
                        if (result != "true" && !componentActivity.isFinishing && !componentActivity.isDestroyed) {
                            isEnabled = false
                            componentActivity.onBackPressedDispatcher.onBackPressed()
                            isEnabled = true
                        }
                    }
                } else if (!componentActivity.isFinishing && !componentActivity.isDestroyed) {
                    isEnabled = false
                    componentActivity.onBackPressedDispatcher.onBackPressed()
                    isEnabled = true
                }
            }
        }
        componentActivity.onBackPressedDispatcher.addCallback(componentActivity, callback)
        backCallback = callback
    }

    @Command
    fun getStatus(invoke: Invoke) {
        mainHandler.post {
            try {
                val pkg = try {
                    WebViewCompat.getCurrentWebViewPackage(activity)
                } catch (_: Throwable) {
                    null
                }
                val res = JSObject()
                res.put("available", true)
                res.put("webviewVersion", pkg?.versionName)
                res.put("browserRunning", collectorWebView != null)
                res.put("windowVisible", activeSession?.windowVisible == true)
                res.put("activeLoginPlatform", if (activeSession?.mode == "login") activeSession?.platform else JSONObject.NULL)
                invoke.resolve(res)
            } catch (ex: Exception) {
                invoke.reject(ex.message ?: "getStatus failed")
            }
        }
    }

    @Command
    fun startSession(invoke: Invoke) {
        val args = try {
            invoke.parseArgs(StartSessionArgs::class.java)
        } catch (ex: Exception) {
            invoke.reject("Invalid startSession args: ${ex.message}")
            return
        }

        mainHandler.post {
            try {
                val platform = args.platform.trim().lowercase(Locale.ROOT)
                val allowed = CANONICAL_PLATFORM_HOSTS[platform]
                if (allowed == null) {
                    invoke.reject("Unsupported collector platform: $platform")
                    return@post
                }

                val normalizedStartUrl = normalizeDesktopProfileUrl(args.url, platform, allowed) ?: args.url
                if (!isAllowedUrl(normalizedStartUrl, platform, allowed)) {
                    invoke.reject("Blocked non-allowlisted start URL")
                    return@post
                }

                // Tear down any previous session cleanly
                destroyCollectorWebViewLocked()

                val session = ActiveSession(
                    jobId = args.jobId,
                    platform = platform,
                    nonce = UUID.randomUUID().toString().replace("-", ""),
                    allowedHosts = allowed,
                    windowVisible = false
                )
                activeSession = session

                val wv = createCollectorWebViewLocked(session)
                collectorWebView = wv

                val root = activity.findViewById<FrameLayout>(android.R.id.content)
                    ?: throw IllegalStateException("Activity content root not found")

                val container = FrameLayout(activity).apply {
                    layoutParams = FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                    alpha = 0f
                    translationX = 10000f
                    isFocusable = false
                    isFocusableInTouchMode = false
                    isClickable = false
                    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
                }
                container.addView(
                    wv,
                    FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                )
                root.addView(container)
                offscreenContainer = container

                if (args.debugVisible) {
                    openVisibleInternal(defaultTitleForPlatform(platform))
                }

                wv.loadUrl(normalizedStartUrl)

                val res = JSObject()
                res.put("ok", true)
                invoke.resolve(res)
            } catch (ex: Exception) {
                destroyCollectorWebViewLocked()
                invoke.reject(ex.message ?: "startSession failed")
            }
        }
    }

    @Command
    fun openVisible(invoke: Invoke) {
        val args = try {
            invoke.parseArgs(OpenVisibleArgs::class.java)
        } catch (ex: Exception) {
            invoke.reject("Invalid openVisible args: ${ex.message}")
            return
        }
        mainHandler.post {
            try {
                val session = activeSession
                if (collectorWebView == null || session == null || session.jobId != args.jobId) {
                    invoke.reject("No active collector session for job ${args.jobId}")
                    return@post
                }
                val title = args.title?.takeIf { it.isNotBlank() }
                    ?: defaultTitleForPlatform(session.platform)
                openVisibleInternal(title)
                val res = JSObject()
                res.put("ok", true)
                invoke.resolve(res)
            } catch (ex: Exception) {
                invoke.reject(ex.message ?: "openVisible failed")
            }
        }
    }

    @Command
    fun hideVisible(invoke: Invoke) {
        val args = try {
            invoke.parseArgs(JobIdArgs::class.java)
        } catch (ex: Exception) {
            invoke.reject("Invalid hideVisible args: ${ex.message}")
            return
        }
        mainHandler.post {
            try {
                if (activeSession?.jobId == args.jobId) {
                    hideVisibleInternal()
                }
                val res = JSObject()
                res.put("ok", true)
                invoke.resolve(res)
            } catch (ex: Exception) {
                invoke.reject(ex.message ?: "hideVisible failed")
            }
        }
    }

    @Command
    fun triggerCapture(invoke: Invoke) {
        val args = try {
            invoke.parseArgs(JobIdArgs::class.java)
        } catch (ex: Exception) {
            invoke.reject("Invalid triggerCapture args: ${ex.message}")
            return
        }
        mainHandler.post {
            try {
                val wv = collectorWebView
                val session = activeSession
                if (wv == null || session == null || session.jobId != args.jobId) {
                    invoke.reject("No active collector session for job ${args.jobId}")
                    return@post
                }
                // Re-inject passive hook safely & capture SSR/DOM snapshot
                wv.evaluateJavascript(buildCaptureScript(session.nonce, session.platform), null)
                val res = JSObject()
                res.put("ok", true)
                invoke.resolve(res)
            } catch (ex: Exception) {
                invoke.reject(ex.message ?: "triggerCapture failed")
            }
        }
    }

    @Command
    fun getCookies(invoke: Invoke) {
        val args = try {
            invoke.parseArgs(GetCookiesArgs::class.java)
        } catch (ex: Exception) {
            invoke.reject("Invalid getCookies args: ${ex.message}")
            return
        }
        try {
            if (!isAllowedUrl(args.url, "douyin", ALL_CANONICAL_COOKIE_HOSTS)) {
                invoke.reject("Blocked getCookies for non-allowlisted or non-HTTPS URL")
                return
            }
            val cookieStr = CookieManager.getInstance().getCookie(args.url) ?: ""
            val res = JSObject()
            res.put("cookies", cookieStr)
            invoke.resolve(res)
        } catch (ex: Exception) {
            invoke.reject(ex.message ?: "getCookies failed")
        }
    }

    @Command
    fun stopSession(invoke: Invoke) {
        val args = try {
            invoke.parseArgs(JobIdArgs::class.java)
        } catch (ex: Exception) {
            invoke.reject("Invalid stopSession args: ${ex.message}")
            return
        }
        mainHandler.post {
            try {
                val current = activeSession
                if (current == null || current.jobId == args.jobId || args.jobId == "*") {
                    destroyCollectorWebViewLocked()
                }
                val res = JSObject()
                res.put("ok", true)
                invoke.resolve(res)
            } catch (ex: Exception) {
                invoke.reject(ex.message ?: "stopSession failed")
            }
        }
    }

    @Command
    fun saveBackupFile(invoke: Invoke) {
        val args = try {
            invoke.parseArgs(SaveBackupFileArgs::class.java)
        } catch (ex: Exception) {
            invoke.reject("Invalid saveBackupFile args: ${ex.message}")
            return
        }

        val safeFilename = args.filename
            .replace(Regex("[\\\\/:*?\"<>|\\x00-\\x1f\\x7f]"), "_")
            .trim()
            .ifEmpty { "seecue-backup.seecue" }

        val decodedBytes = try {
            Base64.decode(args.dataBase64, Base64.DEFAULT)
        } catch (ex: Exception) {
            invoke.reject("Invalid base64 backup data: ${ex.message}")
            return
        }

        synchronized(pendingBackupLock) {
            if (pendingBackupBytes != null) {
                invoke.reject("Another backup save dialog is already open")
                return
            }
            pendingBackupBytes = decodedBytes
        }

        try {
            val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = args.mimeType?.takeIf { it.isNotBlank() } ?: "application/octet-stream"
                putExtra(Intent.EXTRA_TITLE, safeFilename)
            }
            startActivityForResult(invoke, intent, "onSaveBackupResult")
        } catch (ex: Exception) {
            synchronized(pendingBackupLock) {
                pendingBackupBytes = null
            }
            invoke.reject("Failed to open save dialog: ${ex.message}")
        }
    }

    @ActivityCallback
    private fun onSaveBackupResult(invoke: Invoke, result: ActivityResult) {
        val bytes = synchronized(pendingBackupLock) {
            val b = pendingBackupBytes
            pendingBackupBytes = null
            b
        }

        if (result.resultCode == Activity.RESULT_CANCELED) {
            val res = JSObject()
            res.put("saved", false)
            res.put("cancelled", true)
            invoke.resolve(res)
            return
        }

        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null || bytes == null) {
            invoke.reject("Backup save failed or was interrupted")
            return
        }

        try {
            val out = activity.contentResolver.openOutputStream(uri)
                ?: throw IllegalStateException("Cannot open output stream for selected file")
            out.use { stream ->
                stream.write(bytes)
                stream.flush()
            }
            val res = JSObject()
            res.put("saved", true)
            res.put("cancelled", false)
            invoke.resolve(res)
        } catch (ex: Exception) {
            invoke.reject("Failed to write backup file: ${ex.message}")
        }
    }

    @Command
    fun getLoginStatus(invoke: Invoke) {
        mainHandler.post {
            try {
                val res = JSObject()
                res.put("douyin", isPlatformLoggedIn("douyin"))
                res.put("xiaohongshu", isPlatformLoggedIn("xiaohongshu"))
                res.put("weibo", isPlatformLoggedIn("weibo"))
                invoke.resolve(res)
            } catch (ex: Exception) {
                invoke.reject(ex.message ?: "getLoginStatus failed")
            }
        }
    }

    @Command
    fun openLogin(invoke: Invoke) {
        val args = try {
            invoke.parseArgs(OpenLoginArgs::class.java)
        } catch (ex: Exception) {
            invoke.reject("Invalid openLogin args: ${ex.message}")
            return
        }

        mainHandler.post {
            try {
                val platform = args.platform.trim().lowercase(Locale.ROOT)
                val allowed = CANONICAL_PLATFORM_HOSTS[platform]
                if (allowed == null) {
                    invoke.reject("Unsupported login platform: $platform")
                    return@post
                }
                val current = activeSession
                if (current != null && current.mode == "collect") {
                    invoke.reject("BUSY:当前正在读取 TA 的主页，请等完成后再登录。")
                    return@post
                }
                val entryUrl = loginEntryUrlForPlatform(platform)
                    ?: run {
                        invoke.reject("Unsupported login platform: $platform")
                        return@post
                    }

                // Tear down any previous login session cleanly
                destroyCollectorWebViewLocked()

                val session = ActiveSession(
                    jobId = "login_$platform",
                    platform = platform,
                    nonce = UUID.randomUUID().toString().replace("-", ""),
                    allowedHosts = allowed,
                    windowVisible = true,
                    mode = "login"
                )
                activeSession = session

                // Isolated login-only WebView: ZERO JSBridge, ZERO network hook, ZERO capture script
                val wv = createLoginWebViewLocked(session)
                collectorWebView = wv

                val root = activity.findViewById<FrameLayout>(android.R.id.content)
                    ?: throw IllegalStateException("Activity content root not found")
                ensureModalOverlay(root)
                configureModalForLogin(platform)

                modalBody?.removeAllViews()
                modalBody?.addView(
                    wv,
                    FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                )
                modalOverlay?.visibility = View.VISIBLE
                modalOverlay?.bringToFront()

                updateLoginHintUi(isPlatformLoggedIn(platform))
                startLoginStatusPolling(platform)
                wv.loadUrl(entryUrl)

                val res = JSObject()
                res.put("ok", true)
                res.put("platform", platform)
                invoke.resolve(res)
            } catch (ex: Exception) {
                destroyCollectorWebViewLocked()
                invoke.reject(ex.message ?: "openLogin failed")
            }
        }
    }

    @Command
    fun clearSession(invoke: Invoke) {
        val args = try {
            invoke.parseArgs(ClearSessionArgs::class.java)
        } catch (_: Exception) {
            ClearSessionArgs()
        }
        mainHandler.post {
            try {
                val current = activeSession
                if (current != null && current.mode == "collect") {
                    invoke.reject("BUSY:当前正在读取 TA 的主页，请等完成后再清除登录状态。")
                    return@post
                }
                if (current != null && current.mode == "login") {
                    destroyCollectorWebViewLocked()
                }

                val cm = CookieManager.getInstance()
                val platform = args.platform?.trim()?.lowercase(Locale.ROOT)
                val targetPlatforms = if (platform.isNullOrBlank() || platform == "all") {
                    listOf("douyin", "xiaohongshu", "weibo")
                } else {
                    listOf(platform)
                }

                // Clear WebStorage ONLY for allowlisted social platform origins!
                // NEVER call WebStorage.getInstance().deleteAllData() to protect main SPA tauri.localhost!
                val allowHostsForClear = targetPlatforms
                    .flatMap { CANONICAL_PLATFORM_HOSTS[it].orEmpty() }
                    .distinct()
                val resolveOk = {
                    val res = JSObject()
                    res.put("ok", true)
                    invoke.resolve(res)
                }

                if (platform.isNullOrBlank() || platform == "all") {
                    cm.removeAllCookies {
                        mainHandler.post {
                            try {
                                cm.flush()
                                clearSocialWebStorageOrigins(allowHostsForClear)
                                resolveOk()
                            } catch (ex: Exception) {
                                invoke.reject(ex.message ?: "clearSession failed")
                            }
                        }
                    }
                } else {
                    clearCookiesForPlatform(cm, platform)
                    cm.flush()
                    clearSocialWebStorageOrigins(allowHostsForClear)
                    resolveOk()
                }
            } catch (ex: Exception) {
                invoke.reject(ex.message ?: "clearSession failed")
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createCollectorWebViewLocked(
        session: ActiveSession
    ): WebView {
        val platform = session.platform
        val nonce = session.nonce
        val allowedHosts = session.allowedHosts
        val wv = WebView(activity)
        val settings = wv.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        settings.javaScriptCanOpenWindowsAutomatically = false
        settings.setSupportMultipleWindows(false)
        settings.loadWithOverviewMode = true
        settings.useWideViewPort = true
        settings.setSupportZoom(true)
        settings.builtInZoomControls = true
        settings.displayZoomControls = false

        val defaultUa = settings.userAgentString ?: ""
        val chromeMatch = Regex("Chrome/(\\d+)(?:\\.(\\d+\\.\\d+\\.\\d+))?").find(defaultUa)
        val major = chromeMatch?.groupValues?.getOrNull(1)?.takeIf { it.isNotEmpty() } ?: "131"
        val fullSuffix = chromeMatch?.groupValues?.getOrNull(2)?.takeIf { it.isNotEmpty() } ?: "0.0.0"
        val fullVer = "$major.$fullSuffix"
        val desktopUa = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/$major.0.0.0 Safari/537.36"
        settings.userAgentString = desktopUa

        if (WebViewFeature.isFeatureSupported(WebViewFeature.USER_AGENT_METADATA)) {
            try {
                val brands = listOf(
                    UserAgentMetadata.BrandVersion.Builder()
                        .setBrand("Not(A:Brand")
                        .setMajorVersion("99")
                        .setFullVersion("99.0.0.0")
                        .build(),
                    UserAgentMetadata.BrandVersion.Builder()
                        .setBrand("Chromium")
                        .setMajorVersion(major)
                        .setFullVersion(fullVer)
                        .build(),
                    UserAgentMetadata.BrandVersion.Builder()
                        .setBrand("Google Chrome")
                        .setMajorVersion(major)
                        .setFullVersion(fullVer)
                        .build()
                )
                val metadata = UserAgentMetadata.Builder()
                    .setBrandVersionList(brands)
                    .setFullVersion(fullVer)
                    .setPlatform("Windows")
                    .setPlatformVersion("10.0.0")
                    .setArchitecture("x86")
                    .setBitness(64)
                    .setModel("")
                    .setMobile(false)
                    .setWow64(false)
                    .build()
                WebSettingsCompat.setUserAgentMetadata(settings, metadata)
            } catch (_: Throwable) {
                // ignore if WebView build rejects metadata override
            }
        }

        val cm = CookieManager.getInstance()
        cm.setAcceptCookie(true)
        cm.setAcceptThirdPartyCookies(wv, true)

        wv.addJavascriptInterface(CollectorJsBridge(nonce), "__nmCollector")

        val hookScript = buildNetworkHookScript(nonce, platform)
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            val rules = buildOriginRules(platform, allowedHosts)
            if (rules.isNotEmpty()) {
                try {
                    documentStartHandler = WebViewCompat.addDocumentStartJavaScript(wv, hookScript, rules)
                } catch (_: Throwable) {
                    documentStartHandler = null
                }
            }
        }

        wv.webChromeClient = WebChromeClient()
        wv.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val uri = request?.url ?: return true
                if (request.isForMainFrame && request.method.equals("GET", ignoreCase = true)) {
                    val currentUrl = uri.toString()
                    val normalized = normalizeDesktopProfileUrl(currentUrl, platform, allowedHosts)
                    if (normalized != null && normalized != currentUrl) {
                        val s = activeSession
                        if (s != null && s.nonce == nonce && s.rewriteCount < 5 && s.rewrittenTargets.add(normalized)) {
                            s.rewriteCount += 1
                            view?.let { targetView ->
                                targetView.post {
                                    if (activeSession?.nonce == nonce && collectorWebView === targetView) {
                                        targetView.loadUrl(normalized)
                                    }
                                }
                            }
                            return true
                        }
                    }
                }
                return !isAllowedUri(uri, platform, allowedHosts)
            }

            @Deprecated("Deprecated in Java")
            override fun shouldOverrideUrlLoading(view: WebView?, url: String?): Boolean {
                if (url.isNullOrBlank()) return true
                return !isAllowedUrl(url, platform, allowedHosts)
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                if (activeSession?.nonce != nonce) return
                // Fallback injection if document-start script isn't available
                if (documentStartHandler == null && url != null && isAllowedUrl(url, platform, allowedHosts)) {
                    view?.evaluateJavascript(hookScript, null)
                }
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                if (activeSession?.nonce != nonce) return
                if (url != null && isAllowedUrl(url, platform, allowedHosts)) {
                    view?.evaluateJavascript(hookScript, null)
                    view?.evaluateJavascript(buildCaptureScript(nonce, platform), null)
                    // Delayed second snapshot for SPA hydration
                    mainHandler.postDelayed({
                        if (activeSession?.nonce == nonce && collectorWebView === view) {
                            view?.evaluateJavascript(buildCaptureScript(nonce, platform), null)
                        }
                    }, 2200L)
                }
            }
        }

        return wv
    }

    private fun openVisibleInternal(title: String) {
        val wv = collectorWebView ?: return
        val root = activity.findViewById<FrameLayout>(android.R.id.content) ?: return

        ensureModalOverlay(root)
        modalTitleView?.text = title
        modalCloseBtn?.visibility = View.VISIBLE
        modalHintBar?.visibility = View.GONE
        modalProgressBar?.visibility = View.GONE
        (modalDoneBtn?.background as? GradientDrawable)?.setColor(Color.parseColor("#18181B"))
        modalDoneBtn?.setTextColor(Color.WHITE)

        val parent = wv.parent as? ViewGroup
        if (parent !== modalBody) {
            parent?.removeView(wv)
            wv.alpha = 1f
            wv.translationX = 0f
            wv.isFocusable = true
            wv.isFocusableInTouchMode = true
            wv.isClickable = true
            wv.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
            modalBody?.removeAllViews()
            modalBody?.addView(
                wv,
                FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
            )
        }

        modalOverlay?.visibility = View.VISIBLE
        modalOverlay?.bringToFront()
        activeSession = activeSession?.copy(windowVisible = true)
    }

    private fun hideVisibleInternal() {
        val wv = collectorWebView ?: return
        val hidden = offscreenContainer ?: return

        val parent = wv.parent as? ViewGroup
        if (parent !== hidden) {
            parent?.removeView(wv)
            wv.alpha = 0f
            wv.translationX = 10000f
            wv.isFocusable = false
            wv.isFocusableInTouchMode = false
            wv.isClickable = false
            wv.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
            hidden.removeAllViews()
            hidden.addView(
                wv,
                FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
            )
        }

        modalOverlay?.visibility = View.GONE
        activeSession = activeSession?.copy(windowVisible = false)
    }

    private fun ensureModalOverlay(root: FrameLayout) {
        if (modalOverlay != null) return

        val overlay = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.WHITE)
            isClickable = true
            isFocusable = true
            visibility = View.GONE
        }

        val header = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.parseColor("#FAFAFA"))
            val padH = dp(12)
            val padV = dp(10)
            setPadding(padH, padV, padH, padV)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }

        val closeBtn = TextView(activity).apply {
            text = "关闭"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setTextColor(Color.parseColor("#52525B"))
            setPadding(dp(12), dp(6), dp(12), dp(6))
            setOnClickListener {
                val session = activeSession ?: return@setOnClickListener
                if (session.mode == "login") {
                    finishLoginSessionLocked(session.platform)
                } else {
                    hideVisibleInternal()
                    emitModalAction(session.jobId, "closed")
                }
            }
        }

        val titleView = TextView(activity).apply {
            text = "登录"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#18181B"))
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }

        val doneBg = GradientDrawable().apply {
            setColor(Color.parseColor("#18181B"))
            cornerRadius = dp(8).toFloat()
        }
        val doneBtn = TextView(activity).apply {
            text = "完成"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.WHITE)
            background = doneBg
            setPadding(dp(14), dp(6), dp(14), dp(6))
            setOnClickListener {
                val session = activeSession ?: return@setOnClickListener
                if (session.mode == "login") {
                    finishLoginSessionLocked(session.platform)
                } else {
                    hideVisibleInternal()
                    emitModalAction(session.jobId, "resume")
                }
            }
        }

        header.addView(closeBtn)
        header.addView(titleView)
        header.addView(doneBtn)

        val progressBar = ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(2)
            )
            max = 100
            progress = 0
            visibility = View.GONE
            progressDrawable.setColorFilter(
                Color.parseColor("#B85032"),
                android.graphics.PorterDuff.Mode.SRC_IN
            )
        }

        val divider = View(activity).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                1
            )
            setBackgroundColor(Color.parseColor("#E4E4E7"))
        }

        val body = FrameLayout(activity).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
            setBackgroundColor(Color.WHITE)
        }

        val hintDot = View(activity).apply {
            val lp = LinearLayout.LayoutParams(dp(6), dp(6))
            lp.marginEnd = dp(6)
            layoutParams = lp
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor("#A1A1AA"))
            }
        }
        val hintText = TextView(activity).apply {
            text = "完成登录后，点右上角「完成」返回"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setTextColor(Color.parseColor("#52525B"))
        }
        val hintBar = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#FAFAFA"))
            setPadding(dp(12), dp(8), dp(12), dp(8))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
            visibility = View.GONE
            addView(hintDot)
            addView(hintText)
        }

        overlay.addView(header)
        overlay.addView(progressBar)
        overlay.addView(divider)
        overlay.addView(body)
        overlay.addView(hintBar)

        ViewCompat.setOnApplyWindowInsetsListener(overlay) { _, insets ->
            val sysBars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            header.setPadding(dp(12), sysBars.top + dp(10), dp(12), dp(10))
            hintBar.setPadding(dp(12), dp(8), dp(12), sysBars.bottom + dp(8))
            body.setPadding(0, 0, 0, if (hintBar.visibility == View.VISIBLE) 0 else sysBars.bottom)
            insets
        }

        root.addView(overlay)
        modalOverlay = overlay
        modalTitleView = titleView
        modalCloseBtn = closeBtn
        modalDoneBtn = doneBtn
        modalProgressBar = progressBar
        modalHintBar = hintBar
        modalHintDot = hintDot
        modalHintText = hintText
        modalBody = body
    }

    private fun configureModalForLogin(platform: String) {
        modalTitleView?.text = defaultTitleForPlatform(platform)
        modalCloseBtn?.visibility = View.INVISIBLE
        modalHintBar?.visibility = View.VISIBLE
        modalProgressBar?.visibility = View.GONE
        modalProgressBar?.progress = 0
        modalProgressBar?.progressDrawable?.setColorFilter(
            Color.parseColor("#B85032"),
            android.graphics.PorterDuff.Mode.SRC_IN
        )
        (modalDoneBtn?.background as? GradientDrawable)?.setColor(Color.TRANSPARENT)
        modalDoneBtn?.setTextColor(Color.parseColor("#18181B"))
        modalBody?.setPadding(0, 0, 0, 0)
    }

    private fun updateLoginHintUi(loggedIn: Boolean) {
        val dotBg = modalHintDot?.background as? GradientDrawable
        val doneBg = modalDoneBtn?.background as? GradientDrawable
        if (loggedIn) {
            dotBg?.setColor(Color.parseColor("#16A34A"))
            modalHintText?.text = "已检测到登录状态，点右上角「完成」即可返回"
            modalHintText?.setTextColor(Color.parseColor("#166534"))
            doneBg?.setColor(Color.parseColor("#B85032"))
            modalDoneBtn?.setTextColor(Color.WHITE)
        } else {
            dotBg?.setColor(Color.parseColor("#A1A1AA"))
            modalHintText?.text = "完成登录后，点右上角「完成」返回"
            modalHintText?.setTextColor(Color.parseColor("#52525B"))
            doneBg?.setColor(Color.TRANSPARENT)
            modalDoneBtn?.setTextColor(Color.parseColor("#18181B"))
        }
    }

    private fun startLoginStatusPolling(platform: String) {
        stopLoginStatusPolling()
        val runnable = object : Runnable {
            override fun run() {
                val session = activeSession ?: return
                if (session.mode != "login" || session.platform != platform) return
                updateLoginHintUi(isPlatformLoggedIn(platform))
                mainHandler.postDelayed(this, 1500L)
            }
        }
        loginPollRunnable = runnable
        mainHandler.postDelayed(runnable, 1500L)
    }

    private fun stopLoginStatusPolling() {
        loginPollRunnable?.let { mainHandler.removeCallbacks(it) }
        loginPollRunnable = null
    }

    private fun finishLoginSessionLocked(platform: String) {
        stopLoginStatusPolling()
        try {
            CookieManager.getInstance().flush()
        } catch (_: Throwable) {
            // ignore
        }
        val loggedIn = try {
            isPlatformLoggedIn(platform)
        } catch (_: Throwable) {
            false
        }
        destroyCollectorWebViewLocked()
        val payload = JSObject()
        payload.put("platform", platform)
        payload.put("loggedIn", loggedIn)
        trigger("login-closed", payload)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createLoginWebViewLocked(session: ActiveSession): WebView {
        val platform = session.platform
        val nonce = session.nonce
        val allowedHosts = session.allowedHosts
        val wv = WebView(activity)
        val settings = wv.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        settings.javaScriptCanOpenWindowsAutomatically = false
        settings.setSupportMultipleWindows(false)
        settings.loadWithOverviewMode = true
        settings.useWideViewPort = true
        settings.setSupportZoom(true)
        settings.builtInZoomControls = true
        settings.displayZoomControls = false

        val defaultUa = settings.userAgentString ?: ""
        val chromeMatch = Regex("Chrome/(\\d+)(?:\\.(\\d+\\.\\d+\\.\\d+))?").find(defaultUa)
        val major = chromeMatch?.groupValues?.getOrNull(1)?.takeIf { it.isNotEmpty() } ?: "131"
        settings.userAgentString = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/$major.0.0.0 Safari/537.36"

        val cm = CookieManager.getInstance()
        cm.setAcceptCookie(true)
        cm.setAcceptThirdPartyCookies(wv, true)

        wv.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                if (activeSession?.nonce != nonce) return
                val bar = modalProgressBar ?: return
                if (newProgress in 1..99) {
                    bar.visibility = View.VISIBLE
                    bar.progress = newProgress
                } else {
                    bar.visibility = View.GONE
                    bar.progress = 0
                }
            }
        }
        wv.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val uri = request?.url ?: return true
                return !isAllowedUri(uri, platform, allowedHosts)
            }

            @Deprecated("Deprecated in Java")
            override fun shouldOverrideUrlLoading(view: WebView?, url: String?): Boolean {
                if (url.isNullOrBlank()) return true
                return !isAllowedUrl(url, platform, allowedHosts)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                if (activeSession?.nonce != nonce) return
                modalProgressBar?.visibility = View.GONE
                try {
                    CookieManager.getInstance().flush()
                } catch (_: Throwable) {
                    // ignore
                }
                updateLoginHintUi(isPlatformLoggedIn(platform))
            }
        }

        return wv
    }

    private fun loginEntryUrlForPlatform(platform: String): String? = when (platform) {
        "douyin" -> "https://www.douyin.com/"
        "xiaohongshu" -> "https://www.xiaohongshu.com/"
        "weibo" -> "https://weibo.com/"
        else -> null
    }

    private fun authOriginsForPlatform(platform: String): List<String> = when (platform) {
        "douyin" -> listOf("https://www.douyin.com", "https://douyin.com", "https://iesdouyin.com")
        "xiaohongshu" -> listOf("https://www.xiaohongshu.com", "https://xiaohongshu.com")
        "weibo" -> listOf(
            "https://weibo.com",
            "https://m.weibo.cn",
            "https://weibo.cn",
            "https://passport.weibo.com",
            "https://login.sina.com.cn",
            "https://passport.sina.com.cn"
        )
        else -> emptyList()
    }

    private fun baseDomainsForPlatform(platform: String): List<String> = when (platform) {
        "douyin" -> listOf("douyin.com", "iesdouyin.com")
        "xiaohongshu" -> listOf("xiaohongshu.com")
        "weibo" -> listOf("weibo.com", "weibo.cn", "sina.com.cn")
        else -> emptyList()
    }

    private fun isPlatformLoggedIn(platform: String): Boolean {
        val cm = CookieManager.getInstance()
        val cookieMap = mutableMapOf<String, String>()
        for (origin in authOriginsForPlatform(platform)) {
            val raw = cm.getCookie(origin) ?: continue
            raw.split(";").forEach { pair ->
                val eqIdx = pair.indexOf("=")
                if (eqIdx > 0) {
                    val name = pair.substring(0, eqIdx).trim()
                    val value = pair.substring(eqIdx + 1).trim()
                    if (name.isNotEmpty() && value.isNotEmpty() && !cookieMap.containsKey(name)) {
                        cookieMap[name] = value
                    }
                }
            }
        }
        return when (platform) {
            // Xiaohongshu: strictly exclude visitor device cookie `a1`
            "xiaohongshu" -> cookieMap.containsKey("web_session") || cookieMap.containsKey("id_token")
            // Weibo: require SUB AND (SUBP/ALF/SSOLoginState OR non-visitor SUB)
            "weibo" -> {
                val sub = cookieMap["SUB"] ?: return false
                cookieMap.containsKey("SUBP") ||
                    cookieMap.containsKey("ALF") ||
                    cookieMap.containsKey("SSOLoginState") ||
                    !sub.startsWith("_2Ak")
            }
            // Douyin: auth session cookies only (exclude anonymous ttwid)
            "douyin" -> cookieMap.containsKey("sessionid") ||
                cookieMap.containsKey("sessionid_ss") ||
                cookieMap.containsKey("sid_tt") ||
                cookieMap.containsKey("uid_tt")
            else -> false
        }
    }

    private fun clearCookiesForPlatform(cm: CookieManager, platform: String) {
        val origins = authOriginsForPlatform(platform)
        val baseDomains = baseDomainsForPlatform(platform)
        val seenNames = mutableSetOf<String>()
        for (origin in origins) {
            val existing = cm.getCookie(origin) ?: continue
            existing.split(";").forEach { pair ->
                val name = pair.substringBefore("=").trim()
                if (name.isNotEmpty()) {
                    seenNames.add(name)
                    cm.setCookie(origin, "$name=; Max-Age=0; Path=/")
                    cm.setCookie(origin, "$name=; Max-Age=0; Path=/; Secure")
                }
            }
        }
        for (baseDomain in baseDomains) {
            val origin = "https://$baseDomain"
            for (name in seenNames) {
                cm.setCookie(origin, "$name=; Domain=.$baseDomain; Path=/; Max-Age=0; Secure")
                cm.setCookie(origin, "$name=; Domain=.$baseDomain; Path=/; Max-Age=0")
                cm.setCookie(origin, "$name=; Domain=$baseDomain; Path=/; Max-Age=0; Secure")
                cm.setCookie(origin, "$name=; Domain=$baseDomain; Path=/; Max-Age=0")
            }
        }
    }

    private fun clearSocialWebStorageOrigins(allowHosts: List<String>) {
        if (allowHosts.isEmpty()) return
        try {
            val storage = WebStorage.getInstance()
            storage.getOrigins { originsMap ->
                if (originsMap == null) return@getOrigins
                for (rawKey in originsMap.keys) {
                    val origin = rawKey?.toString() ?: continue
                    val host = try {
                        Uri.parse(origin).host?.let { normalizeHost(it) }
                    } catch (_: Throwable) {
                        null
                    } ?: continue
                    if (host == "tauri.localhost" || host == "localhost" || host == "127.0.0.1") {
                        continue
                    }
                    if (hostMatchesAny(host, allowHosts)) {
                        try {
                            storage.deleteOrigin(origin)
                        } catch (_: Throwable) {
                            // ignore per-origin failure
                        }
                    }
                }
            }
        } catch (_: Throwable) {
            // ignore WebStorage enumeration errors
        }
    }

    private fun destroyCollectorWebViewLocked() {
        stopLoginStatusPolling()
        try {
            documentStartHandler?.remove()
        } catch (_: Throwable) {
            // ignore
        }
        documentStartHandler = null

        val wv = collectorWebView
        if (wv != null) {
            try {
                wv.stopLoading()
                (wv.parent as? ViewGroup)?.removeView(wv)
                wv.removeJavascriptInterface("__nmCollector")
                wv.destroy()
            } catch (_: Throwable) {
                // ignore
            }
        }
        collectorWebView = null

        offscreenContainer?.let { (it.parent as? ViewGroup)?.removeView(it) }
        offscreenContainer = null

        modalOverlay?.let {
            it.visibility = View.GONE
            (it.parent as? ViewGroup)?.removeView(it)
        }
        modalOverlay = null
        modalTitleView = null
        modalCloseBtn = null
        modalDoneBtn = null
        modalProgressBar = null
        modalHintBar = null
        modalHintDot = null
        modalHintText = null
        modalBody = null

        activeSession = null
    }

    private fun emitModalAction(jobId: String, action: String) {
        val payload = JSObject()
        payload.put("jobId", jobId)
        payload.put("action", action)
        trigger("modal-action", payload)
    }

    private inner class CollectorJsBridge(private val expectedNonce: String) {
        private fun sanitizeOptionalMeta(raw: String?, maxLen: Int): String? {
            if (raw.isNullOrBlank()) return null
            val trimmed = raw.trim()
            if (trimmed == "undefined" || trimmed == "null") return null
            if (trimmed.length > maxLen) return null
            return trimmed
        }

        @JavascriptInterface
        fun onApi(nonce: String?, url: String?, status: Int, bodyText: String?) {
            onApi(nonce, url, status, bodyText, null, null)
        }

        @JavascriptInterface
        fun onApi(
            nonce: String?,
            url: String?,
            status: Int,
            bodyText: String?,
            pageUrl: String?,
            postData: String?
        ) {
            val session = activeSession ?: return
            if (nonce == null || nonce != session.nonce || nonce != expectedNonce) return
            if (url.isNullOrBlank() || bodyText.isNullOrBlank()) return
            if (bodyText.length > 2 * 1024 * 1024) return
            if (!isAllowedUrl(url, session.platform, session.allowedHosts)) return
            val cleanPageUrl = sanitizeOptionalMeta(pageUrl, 4096)
            val cleanPostData = sanitizeOptionalMeta(postData, 65536)
            val jobId = session.jobId
            mainHandler.post {
                val current = activeSession ?: return@post
                if (current.nonce != expectedNonce || current.jobId != jobId) return@post
                val payload = JSObject()
                payload.put("jobId", jobId)
                payload.put("url", url)
                payload.put("status", status)
                payload.put("bodyText", bodyText)
                if (cleanPageUrl != null) {
                    payload.put("pageUrl", cleanPageUrl)
                }
                if (cleanPostData != null) {
                    payload.put("postData", cleanPostData)
                }
                trigger("api-response", payload)
            }
        }

        @JavascriptInterface
        fun onPageState(nonce: String?, jsonPayload: String?) {
            val session = activeSession ?: return
            if (nonce == null || nonce != session.nonce || nonce != expectedNonce) return
            if (jsonPayload.isNullOrBlank()) return
            if (jsonPayload.length > 2 * 1024 * 1024) return
            val jobId = session.jobId
            mainHandler.post {
                val current = activeSession ?: return@post
                if (current.nonce != expectedNonce || current.jobId != jobId) return@post
                val payload = JSObject()
                payload.put("jobId", jobId)
                payload.put("payloadJson", jsonPayload)
                trigger("page-state", payload)
            }
        }
    }

    private fun dp(value: Int): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            activity.resources.displayMetrics
        ).toInt()
    }

    private fun defaultTitleForPlatform(platform: String): String = when (platform) {
        "douyin" -> "登录抖音"
        "xiaohongshu" -> "登录小红书"
        "weibo" -> "登录微博"
        else -> "登录账号"
    }

    private fun normalizeHost(raw: String): String {
        return raw.trim().lowercase(Locale.ROOT).trimStart('[').trimEnd(']')
    }

    private fun isAllowedUrl(urlStr: String, platform: String, allowedHosts: List<String>): Boolean {
        if (urlStr.contains('\\')) return false
        return try {
            isAllowedUri(Uri.parse(urlStr), platform, allowedHosts)
        } catch (_: Throwable) {
            false
        }
    }

    private fun isAllowedUri(uri: Uri, platform: String, allowedHosts: List<String>): Boolean {
        val rawStr = uri.toString()
        if (rawStr.contains('\\')) return false
        if (!uri.userInfo.isNullOrEmpty()) return false
        if (uri.port != -1) return false
        val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: return false
        val allowHttp = platform.equals("weibo", ignoreCase = true)
        if (scheme != "https" && !(allowHttp && scheme == "http")) {
            return false
        }
        val host = uri.host?.let { normalizeHost(it) } ?: return false
        if (host.isEmpty() || host.endsWith(".")) return false
        if (host == "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return false
        // Reject raw IPv4/IPv6 literals
        if (host.contains(":") || host.matches(Regex("^\\d{1,3}(\\.\\d{1,3}){3}$"))) return false
        return allowedHosts.any { allowed ->
            host == allowed || host.endsWith(".$allowed")
        }
    }

    private fun hostMatchesAny(host: String, domains: List<String>): Boolean {
        val clean = normalizeHost(host)
        return domains.any { base -> clean == base || clean.endsWith(".$base") }
    }

    private fun isAuthOrChallengeUri(uri: Uri): Boolean {
        val host = uri.host?.let { normalizeHost(it) } ?: ""
        if (host.startsWith("passport.") ||
            host.startsWith("login.") ||
            host.startsWith("sso.") ||
            host == "sec.douyin.com" ||
            host.endsWith(".sec.douyin.com") ||
            host.startsWith("verify.")
        ) {
            return true
        }
        val authSegments = setOf(
            "visitor",
            "login",
            "newlogin",
            "passport",
            "captcha",
            "verifycenter",
            "website-login"
        )
        return (uri.path ?: "")
            .split('/')
            .any { seg -> seg.isNotEmpty() && seg.lowercase(Locale.ROOT) in authSegments }
    }

    private fun isSafeProfileId(value: String?): Boolean {
        if (value.isNullOrEmpty()) return false
        if (value.equals("self", ignoreCase = true)) return false
        return value.all { it in 'a'..'z' || it in 'A'..'Z' || it in '0'..'9' || it == '_' || it == '-' }
    }

    private fun isDigitsMin(value: String?, minLen: Int): Boolean {
        if (value == null || value.length < minLen) return false
        return value.all { it in '0'..'9' }
    }

    private fun isHexNonEmpty(value: String?): Boolean {
        if (value.isNullOrEmpty()) return false
        return value.all { it in '0'..'9' || it in 'a'..'f' || it in 'A'..'F' }
    }

    private fun normalizeDesktopProfileUrl(
        rawUrl: String,
        platform: String,
        allowedHosts: List<String>
    ): String? {
        if (rawUrl.contains('\\')) return null
        val uri = try {
            Uri.parse(rawUrl.trim())
        } catch (_: Throwable) {
            return null
        }
        if (!uri.userInfo.isNullOrEmpty() || uri.port != -1) return null
        val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: return null
        if (scheme != "http" && scheme != "https") return null
        val host = uri.host?.let { normalizeHost(it) } ?: return null
        if (host.isEmpty() || host.endsWith(".")) return null
        if (isAuthOrChallengeUri(uri)) {
            return if (isAllowedUri(uri, platform, allowedHosts)) rawUrl else null
        }

        val path = uri.path ?: ""
        val pathLower = path.lowercase(Locale.ROOT)
        val segs = path.split('/').filter { it.isNotEmpty() }

        val candidate: String = when (platform.lowercase(Locale.ROOT)) {
            "douyin" -> {
                if (!hostMatchesAny(host, listOf("douyin.com", "iesdouyin.com", "v.douyin.com"))) {
                    return null
                }
                val upgraded = if (scheme == "http") {
                    uri.buildUpon().scheme("https").build().toString()
                } else {
                    uri.toString()
                }

                if (hostMatchesAny(host, listOf("iesdouyin.com")) &&
                    segs.size == 3 &&
                    segs[0].equals("share", ignoreCase = true) &&
                    segs[2].isNotEmpty() &&
                    segs[2].all { it in '0'..'9' }
                ) {
                    val kind = segs[1].lowercase(Locale.ROOT)
                    if (kind == "video") {
                        return "https://www.douyin.com/video/${segs[2]}".takeIf {
                            isAllowedUrl(it, platform, allowedHosts)
                        }
                    } else if (kind == "note" || kind == "slides") {
                        return "https://www.douyin.com/note/${segs[2]}".takeIf {
                            isAllowedUrl(it, platform, allowedHosts)
                        }
                    }
                }

                val hasModalId = uri.getQueryParameter("modal_id") != null
                if (hasModalId ||
                    pathLower.contains("/video/") ||
                    pathLower.contains("/note/") ||
                    pathLower.contains("/slides/") ||
                    pathLower.contains("/share/video/") ||
                    pathLower.contains("/share/note/") ||
                    pathLower.contains("/aweme/") ||
                    pathLower.contains("/api/")
                ) {
                    upgraded
                } else {
                    var rewritten: String? = null
                    if (hostMatchesAny(host, listOf("douyin.com", "iesdouyin.com"))) {
                        val idx = path.indexOf("/share/user/", ignoreCase = true)
                        if (idx >= 0) {
                            val id = path.substring(idx + "/share/user/".length).substringBefore('/').trim()
                            val querySecUid = (
                                uri.getQueryParameter("sec_uid")?.trim()?.takeIf { it.isNotEmpty() }
                                    ?: uri.getQueryParameter("sec_user_id")?.trim()?.takeIf { it.isNotEmpty() }
                                )
                            if (id.isNotEmpty() &&
                                id.all { it in '0'..'9' } &&
                                querySecUid != null &&
                                isSafeProfileId(querySecUid) &&
                                !querySecUid.all { it in '0'..'9' }
                            ) {
                                rewritten = "https://www.douyin.com/user/$querySecUid"
                            } else if (isSafeProfileId(id)) {
                                rewritten = "https://www.douyin.com/user/$id"
                            }
                        }
                    }
                    if (rewritten == null && (
                        hostMatchesAny(host, listOf("iesdouyin.com")) ||
                            host == "m.douyin.com" ||
                            pathLower.startsWith("/share/user") ||
                            pathLower.startsWith("/share/profile")
                        )
                    ) {
                        val secUid = uri.getQueryParameter("sec_uid") ?: uri.getQueryParameter("sec_user_id")
                        if (isSafeProfileId(secUid)) {
                            rewritten = "https://www.douyin.com/user/$secUid"
                        }
                    }
                    rewritten ?: upgraded
                }
            }
            "weibo" -> {
                if (!hostMatchesAny(host, allowedHosts)) return null
                val isSinglePost = pathLower.contains("/detail/") ||
                    pathLower.contains("/status/") ||
                    (segs.size >= 2 &&
                        segs[0].all { it in '0'..'9' } &&
                        segs[1].all { it in 'a'..'z' || it in 'A'..'Z' || it in '0'..'9' } &&
                        segs[1].lowercase(Locale.ROOT) !in setOf("profile", "fans", "follow", "home", "info"))
                if (isSinglePost) {
                    if (hostMatchesAny(host, listOf("weibo.com")) && scheme == "http") {
                        uri.buildUpon().scheme("https").build().toString()
                    } else {
                        uri.toString()
                    }
                } else if (hostMatchesAny(host, listOf("m.weibo.cn", "weibo.cn")) &&
                    !hostMatchesAny(host, listOf("passport.weibo.cn"))
                ) {
                    var rewritten: String? = null
                    if (segs.size == 2 &&
                        (segs[0].equals("u", ignoreCase = true) || segs[0].equals("profile", ignoreCase = true)) &&
                        isDigitsMin(segs[1], 5)
                    ) {
                        rewritten = "https://weibo.com/u/${segs[1]}"
                    } else if ((segs.size == 2 || segs.size == 3) &&
                        segs[0].equals("p", ignoreCase = true) &&
                        (segs.size == 2 || segs[2].lowercase(Locale.ROOT) in setOf("home", "weibo", "album", "info"))
                    ) {
                        val pid = segs[1]
                        val uid = when {
                            pid.startsWith("100505") -> pid.removePrefix("100505")
                            pid.startsWith("107603") -> pid.removePrefix("107603")
                            else -> null
                        }
                        if (isDigitsMin(uid, 5)) {
                            rewritten = "https://weibo.com/u/$uid"
                        }
                    } else if (segs.size == 2 &&
                        segs[0].equals("p", ignoreCase = true) &&
                        segs[1].equals("index", ignoreCase = true)
                    ) {
                        val cid = uri.getQueryParameter("containerid") ?: ""
                        val rest = when {
                            cid.startsWith("100505") -> cid.removePrefix("100505")
                            cid.startsWith("107603") -> cid.removePrefix("107603")
                            else -> null
                        }
                        if (rest != null) {
                            val digits = rest.takeWhile { it in '0'..'9' }
                            val tail = rest.substring(digits.length)
                            if (digits.length >= 5 && (tail.isEmpty() || tail.startsWith("_") || tail.startsWith("-"))) {
                                rewritten = "https://weibo.com/u/$digits"
                            }
                        }
                    } else if (host == "weibo.cn" && segs.size == 1 && isDigitsMin(segs[0], 5)) {
                        rewritten = "https://weibo.com/u/${segs[0]}"
                    } else if (segs.size == 2 && segs[0].equals("n", ignoreCase = true)) {
                        val seg = segs[1]
                        val segLower = seg.lowercase(Locale.ROOT)
                        if (seg.isNotEmpty() &&
                            !seg.contains('/') &&
                            !seg.contains('\\') &&
                            !seg.contains('@') &&
                            !seg.contains('?') &&
                            !seg.contains('#') &&
                            !seg.contains("..") &&
                            !segLower.contains("%2e") &&
                            !segLower.contains("%40") &&
                            !segLower.contains("%2f") &&
                            !segLower.contains("%5c")
                        ) {
                            rewritten = "https://weibo.com/n/${Uri.encode(seg)}"
                        }
                    }
                    rewritten ?: uri.toString()
                } else if (hostMatchesAny(host, listOf("weibo.com")) && scheme == "http") {
                    uri.buildUpon().scheme("https").build().toString()
                } else {
                    uri.toString()
                }
            }
            "xiaohongshu" -> {
                if (!hostMatchesAny(host, listOf("xiaohongshu.com", "xhslink.com"))) return null
                val upgradedUri = if (scheme == "http") uri.buildUpon().scheme("https").build() else uri
                if (pathLower.contains("/explore/") ||
                    pathLower.contains("/discovery/item/") ||
                    pathLower.contains("/search_result/")
                ) {
                    upgradedUri.toString()
                } else {
                    val isMobileOrBare = host == "m.xiaohongshu.com" || host == "xiaohongshu.com"
                    val isXhs = hostMatchesAny(host, listOf("xiaohongshu.com"))
                    val isH5 = path.startsWith("/h5/user/profile/")
                    val hexId = when {
                        path.startsWith("/h5/user/profile/") -> path.removePrefix("/h5/user/profile/").trimEnd('/')
                        path.startsWith("/user/profile/") -> path.removePrefix("/user/profile/").trimEnd('/')
                        else -> null
                    }
                    if (hexId != null && !hexId.contains('/') && isHexNonEmpty(hexId) && (isMobileOrBare || (isXhs && isH5))) {
                        val keptQuery = upgradedUri.encodedQuery
                            ?.split('&')
                            ?.filter { pair ->
                                if (pair.isEmpty()) return@filter false
                                val rawKey = pair.substringBefore('=')
                                val key = Uri.decode(rawKey).lowercase(Locale.ROOT)
                                !key.startsWith("utm_") && key != "xhsshare"
                            }
                            ?.joinToString("&")
                            ?.takeIf { it.isNotEmpty() }
                        val builder = upgradedUri.buildUpon()
                            .scheme("https")
                            .authority("www.xiaohongshu.com")
                            .path("/user/profile/$hexId")
                            .fragment(null)
                            .encodedQuery(keptQuery)
                        builder.build().toString()
                    } else {
                        upgradedUri.toString()
                    }
                }
            }
            else -> return null
        }

        return if (isAllowedUrl(candidate, platform, allowedHosts)) candidate else null
    }

    private fun buildOriginRules(platform: String, allowedHosts: List<String>): Set<String> {
        val rules = mutableSetOf<String>()
        val allowHttp = platform.equals("weibo", ignoreCase = true)
        for (host in allowedHosts) {
            val clean = normalizeHost(host)
            if (clean.isEmpty()) continue
            rules.add("https://$clean")
            rules.add("https://*.$clean")
            if (allowHttp) {
                rules.add("http://$clean")
                rules.add("http://*.$clean")
            }
        }
        return rules
    }

    private fun buildNetworkHookScript(nonce: String, platform: String): String {
        val safeNonce = JSONObject.quote(nonce)
        val safePlatform = JSONObject.quote(platform)
        return """
(function(){
  try { if (window.self !== window.top) return; } catch (e) { return; }
  try {
    var NONCE = $safeNonce;
    var PLATFORM = $safePlatform;
    if (window.__nmHookInstalled) return;
    window.__nmHookInstalled = true;
    var MAX_BODY = 2097152;
    var MAX_POST_DATA = 65536;
    var PATTERNS = [
      '/aweme/v1/web/user/profile/',
      '/aweme/v1/web/aweme/post',
      '/aweme/v1/web/aweme/favorite',
      '/aweme/v1/web/aweme/listcollection',
      '/aweme/v1/web/aweme/recommend',
      '/aweme/v1/web/aweme/familiar',
      '/aweme/v1/web/aweme/repost',
      '/aweme/v1/web/aweme/forward',
      '/aweme/v1/web/social/recommend',
      '/aweme/v1/web/repost/',
      '/aweme/v1/web/recommend/item',
      '/aweme/v1/web/user/repost',
      '/aweme/v1/web/profile/recommend',
      '/api/sns/web/v1/user_posted',
      '/api/sns/web/v1/note/like/page',
      '/api/sns/web/v1/note/collect/page',
      '/api/sns/web/v2/note/collect/page',
      '/ajax/profile/info',
      '/ajax/profile/detail',
      '/ajax/statuses/mymblog',
      '/ajax/statuses/likelist',
      '/api/container/getIndex',
      '/api/container/getindex'
    ];
    function normalizeUrl(u) {
      if (!u) return '';
      try {
        return new URL(String(u), String(window.location.href || '')).href;
      } catch (e) {
        return String(u || '');
      }
    }
    function extractPostData(raw) {
      try {
        if (!raw) return '';
        if (typeof raw === 'string') {
          return raw.length <= MAX_POST_DATA ? raw : raw.slice(0, MAX_POST_DATA);
        }
        if (typeof URLSearchParams !== 'undefined' && raw instanceof URLSearchParams) {
          var s = raw.toString();
          return s.length <= MAX_POST_DATA ? s : s.slice(0, MAX_POST_DATA);
        }
        return '';
      } catch (e) {
        return '';
      }
    }
    function matched(u) {
      if (!u || typeof u !== 'string') return false;
      var lu = u.toLowerCase();
      for (var i = 0; i < PATTERNS.length; i++) {
        if (lu.indexOf(PATTERNS[i].toLowerCase()) !== -1) return true;
      }
      return false;
    }
    function emitApi(url, status, text, pageUrl, postData) {
      try {
        if (!window.__nmCollector || !text) return;
        if (text.length > MAX_BODY) return;
        var t = text.trim();
        if (t[0] !== '{' && t[0] !== '[') return;
        window.__nmCollector.onApi(
          NONCE,
          String(normalizeUrl(url)),
          Number(status || 200),
          t,
          String(pageUrl || ''),
          String(postData || '')
        );
      } catch (e) {}
    }
    var origFetch = window.fetch;
    if (typeof origFetch === 'function') {
      window.fetch = function() {
        var reqUrl = '';
        var reqPageUrl = '';
        var reqPostData = '';
        try {
          reqPageUrl = String(window.location.href || '');
          var arg0 = arguments[0];
          var arg1 = arguments[1];
          reqUrl = typeof arg0 === 'string' ? arg0 : (arg0 && arg0.url) || '';
          reqUrl = normalizeUrl(reqUrl);
          if (arg1 && arg1.body !== undefined) {
            reqPostData = extractPostData(arg1.body);
          }
        } catch (e) {}
        return origFetch.apply(this, arguments).then(function(resp) {
          try {
            var fullUrl = normalizeUrl((resp && resp.url) || reqUrl);
            if (resp && resp.ok && matched(fullUrl)) {
              resp.clone().text().then(function(txt) {
                emitApi(fullUrl, resp.status, txt, reqPageUrl, reqPostData);
              }).catch(function(){});
            }
          } catch (e) {}
          return resp;
        });
      };
    }
    var origOpen = XMLHttpRequest.prototype.open;
    var origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function(method, url) {
      try {
        this.__nmUrl = normalizeUrl(url);
        this.__nmPageUrl = String(window.location.href || '');
        this.__nmPostData = '';
      } catch (e) {}
      return origOpen.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function(body) {
      var xhr = this;
      var reqPageUrl = '';
      var reqPostData = '';
      try {
        reqPageUrl = String(window.location.href || xhr.__nmPageUrl || '');
        reqPostData = extractPostData(body);
        xhr.__nmPageUrl = reqPageUrl;
        xhr.__nmPostData = reqPostData;
        xhr.addEventListener('load', function() {
          try {
            var u = normalizeUrl(xhr.responseURL || xhr.__nmUrl || '');
            if (xhr.status >= 200 && xhr.status < 300 && matched(u)) {
              var rt = xhr.responseType || '';
              if (rt === '' || rt === 'text') {
                emitApi(u, xhr.status, xhr.responseText || '', reqPageUrl, reqPostData);
              } else if (rt === 'json' && xhr.response) {
                emitApi(u, xhr.status, JSON.stringify(xhr.response), reqPageUrl, reqPostData);
              }
            }
          } catch (e) {}
        });
      } catch (e) {}
      return origSend.apply(this, arguments);
    };
  } catch (e) {}
})();
        """.trimIndent()
    }

    private fun buildCaptureScript(nonce: String, platform: String): String {
        val safeNonce = JSONObject.quote(nonce)
        val safePlatform = JSONObject.quote(platform)
        return """
(function(){
  try {
    var NONCE = $safeNonce;
    var PLATFORM = $safePlatform;
    var url = String(window.location.href || '');
    var title = String(document.title || '');
    var bodyText = String((document.body && document.body.innerText) || '').slice(0, 3000);
    var combined = title + '\n' + bodyText;

    var hasCaptcha = /验证码|安全验证|人机验证|拖动滑块|完成拼图|请点击下图|旋转图片|环境异常|访问频次过高/.test(combined)
      || /captcha|verifycenter|sec\.douyin|baxia/i.test(url);
    var hasLoginWall = /扫码登录|请先登录|登录后查看更多|立即登录|手机验证码登录|账号登录|登录\/注册/.test(combined)
      || /passport\.weibo\.com|login\.sina\.com\.cn|\/login\b/i.test(url);
    var isSinglePost = false;
    if (PLATFORM === 'douyin') isSinglePost = /\/(?:video|note|slides|share\/video|share\/note)\//.test(url);
    else if (PLATFORM === 'xiaohongshu') isSinglePost = /\/(?:explore|discovery\/item|search_result)\//.test(url);
    else if (PLATFORM === 'weibo') isSinglePost = /\/(?:detail|status)\//.test(url);

    var isPrivateHint = /设为私密|已设为私密|暂不公开|隐私保护|内容不可见|私密账号|对方已隐藏|仅自己可见|暂无权限/.test(bodyText);

    function pick(sels) {
      for (var i = 0; i < sels.length; i++) {
        var el = document.querySelector(sels[i]);
        var t = el && (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (t) return t;
      }
      return undefined;
    }

    var profile = { stats: [], tags: [] };
    var cards = [];
    var ssrState = null;

    if (PLATFORM === 'douyin') {
      profile.nickname = pick(['[data-e2e="user-info"] h1', 'main h1', 'h1', '.nickname', '[class*="user-name"]']);
      profile.bio = pick(['[data-e2e="user-info-desc"]', '[class*="signature"]', '[class*="desc"]']);
      var ipm = bodyText.match(/IP属地[:：]\s*([^\s\n]+)/);
      if (ipm) profile.ipLocation = ipm[1];
      var hm = bodyText.match(/抖音号[:：]\s*([A-Za-z0-9._-]+)/);
      if (hm) profile.handle = hm[1];
      try {
        var rdEl = document.getElementById('RENDER_DATA');
        if (rdEl && rdEl.textContent) {
          ssrState = ssrState || {};
          ssrState.renderData = JSON.parse(decodeURIComponent(rdEl.textContent));
        }
      } catch (e) {}
      try {
        if (window._ROUTER_DATA && typeof window._ROUTER_DATA === 'object') {
          ssrState = ssrState || {};
          ssrState.routerData = window._ROUTER_DATA;
        }
      } catch (e) {}
      var skipDyPostsDom = false;
      try {
        var st = (new URL(url).searchParams.get('showTab') || '').toLowerCase();
        if (st === 'like' || st === 'favorite' || st === 'collect' || st === 'recommend' || st === 'repost' || st === 'forward') {
          skipDyPostsDom = true;
        }
      } catch (e) {}
      if (!skipDyPostsDom) {
        var postListRoot = document.querySelector('[data-e2e="user-post-list"]');
        var dyExcluded = 'header, nav, aside, footer, [role="dialog"], [role="menu"], [data-e2e*="navigation"], #douyin-navigation, [class*="side-nav"], [class*="sidebar" i], [data-e2e="user-like-list"], [data-e2e="user-favorite-list"], [data-e2e="user-collect-list"], [data-e2e="user-recommend-list"], [data-e2e="user-repost-list"]';
        var dyLinks = postListRoot
          ? postListRoot.querySelectorAll('a[href*="/video/"], a[href*="/note/"], a[href*="/slides/"]')
          : document.querySelectorAll('a[href*="/video/"], a[href*="/note/"], a[href*="/slides/"]');
        var dySeen = {};
        for (var i = 0; i < dyLinks.length && cards.length < 20; i++) {
          var a = dyLinks[i];
          if (!postListRoot && a.closest && a.closest(dyExcluded)) continue;
          try {
            if (a.hidden || a.getAttribute('aria-hidden') === 'true') continue;
            var cs = window.getComputedStyle(a);
            if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
            var rc = a.getBoundingClientRect();
            if (rc.width <= 0 || rc.height <= 0) continue;
          } catch (e) {}
          var txt = (a.textContent || '').replace(/\s+/g, ' ').trim();
          if (txt.length < 2) continue;
          var key = txt.slice(0, 60);
          if (dySeen[key]) continue;
          dySeen[key] = true;
          var img = a.querySelector('img');
          cards.push({ text: txt.slice(0, 200), url: a.href || undefined, coverUrl: img ? img.src : undefined });
        }
      }
    } else if (PLATFORM === 'xiaohongshu') {
      profile.nickname = pick(['.user-name', '[class*="user-nickname"]', 'main h1', 'h1']);
      profile.bio = pick(['.user-desc', '[class*="user-desc"]']);
      var rid = pick(['.user-redId', '[class*="user-redId"]']);
      if (rid) profile.handle = rid.replace(/小红书号[:：]\s*/i, '').trim();
      var xip = pick(['.user-IP', '[class*="user-IP"]']);
      if (xip) profile.ipLocation = xip.replace(/IP属地[:：]\s*/i, '').trim();
      try {
        if (window.__INITIAL_STATE__ && typeof window.__INITIAL_STATE__ === 'object') {
          ssrState = { initialState: window.__INITIAL_STATE__ };
        }
      } catch (e) {}
      var xCards = document.querySelectorAll('section.note-item, .note-item, [class*="note-item"]');
      var xSeen = {};
      for (var j = 0; j < xCards.length && cards.length < 20; j++) {
        var xc = xCards[j];
        var tEl = xc.querySelector('.title, .footer .title, a.title');
        var xTitle = tEl ? (tEl.textContent || '').replace(/\s+/g, ' ').trim() : '';
        var xText = xTitle || (xc.textContent || '').replace(/\s+/g, ' ').trim();
        if (xText.length < 2) continue;
        var xKey = xText.slice(0, 60);
        if (xSeen[xKey]) continue;
        xSeen[xKey] = true;
        var xa = xc.querySelector('a[href*="/explore/"]');
        var xImg = xc.querySelector('img');
        cards.push({
          title: xTitle ? xTitle.slice(0, 120) : undefined,
          text: xText.slice(0, 240),
          url: xa ? xa.href : undefined,
          coverUrl: xImg ? xImg.src : undefined
        });
      }
    } else if (PLATFORM === 'weibo') {
      profile.nickname = pick(['[class*="ProfileHeader_name"]', '.profile-name', '.txt-shadow', 'h1']);
      profile.bio = pick(['[class*="ProfileHeader_intro"]', '[class*="ProfileHeader_desc"]', '.profile-desc', '.item-info-page .m-text-cut']);
      var wip = bodyText.match(/IP属地[:：]\s*([^\s\n]+)/);
      if (wip) profile.ipLocation = wip[1];
      var wCards = document.querySelectorAll('article, [class*="Feed_body"], .wb-text, .weibo-text');
      var wSeen = {};
      for (var k = 0; k < wCards.length && cards.length < 20; k++) {
        var wc = wCards[k];
        var wText = (wc.textContent || '').replace(/\s+/g, ' ').trim();
        if (wText.length < 4) continue;
        var wKey = wText.slice(0, 60);
        if (wSeen[wKey]) continue;
        wSeen[wKey] = true;
        var wImg = wc.querySelector('img');
        cards.push({
          text: wText.slice(0, 240),
          coverUrl: wImg ? wImg.src : undefined
        });
      }
    }

    var safeSsr = null;
    if (ssrState) {
      try {
        var s = JSON.stringify(ssrState);
        if (s.length <= 1500000) safeSsr = JSON.parse(s);
      } catch (e) {}
    }

    var payload = {
      pageUrl: url,
      pageTitle: title,
      signals: {
        hasLoginWall: hasLoginWall,
        hasCaptcha: hasCaptcha,
        isSinglePost: isSinglePost
      },
      ssrState: safeSsr,
      domSnapshot: {
        profile: profile,
        cards: cards,
        bodyTextSample: bodyText.slice(0, 2000),
        isPrivateHint: isPrivateHint
      }
    };

    if (window.__nmCollector) {
      window.__nmCollector.onPageState(NONCE, JSON.stringify(payload));
    }
  } catch (e) {}
})();
        """.trimIndent()
    }
}
