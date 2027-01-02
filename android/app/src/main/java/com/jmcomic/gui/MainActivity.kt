package com.jmcomic.gui

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract
import android.provider.Settings
import android.text.InputType
import android.util.Log
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.chaquo.python.PyObject
import com.chaquo.python.Python
import com.chaquo.python.android.AndroidPlatform
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean

/**
 * 单 Activity + WebView 架构：
 *
 *   JS  ──Android.call(json)──▶  Kotlin  ──Chaquopy──▶  Python (core.jm_service)
 *   JS  ◀──window.jmOnEvent──  Kotlin  ◀──PyEmitter.emit──  Python
 *
 * 为什么用 WebView 而不是原生 UI：
 *   桌面版本那套「深色卡片 + 胶囊按钮」用 CSS 可以 1:1 复刻，
 *   而 Python 侧（jmcomic 业务逻辑）几乎可以原样复用。
 */
class MainActivity : AppCompatActivity() {

    companion object {
        private const val TAG = "JMComicGUI"
        private const val APP_URL = "file:///android_asset/index.html"
        private const val PREFS_SETTINGS = "jm_aimlabs_settings"
        private const val PREF_DOWNLOAD_DIR = "download_dir"
        private const val REQUEST_CODE_MIGRATE_TREE = 1002
        private const val REQUEST_CODE_DOWNLOAD_TREE = 1003
        private const val REQUEST_CODE_ALL_FILES_ACCESS = 1004
        private const val REQUEST_CODE_LEGACY_STORAGE = 1005
        private const val REQUEST_CODE_OPEN_PUBLIC_DOWNLOAD = 1006
        private const val REQUEST_CODE_LEGACY_OPEN_PUBLIC = 1007
        private const val MAX_MIGRATION_FILES = 50000
        private const val MAX_MIGRATION_BYTES = 64L * 1024L * 1024L * 1024L
        private const val MIGRATION_FREE_SPACE_MARGIN = 64L * 1024L * 1024L
        private const val MAX_MIGRATION_DEPTH = 16
        private val MIGRATION_FILE_EXTS = setOf(
            ".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".pdf", ".zip"
        )
    }

    private lateinit var webView: WebView
    private val main = Handler(Looper.getMainLooper())

    // init() 在后台线程执行；JS 侧的 call() 可能从别的线程读它
    @Volatile private var bridge: PyObject? = null

    // 前台服务 / 通知节流状态（Python 的图片回调来自多个工作线程）
    @Volatile private var notifRunning = false
    @Volatile private var lastNotifAt = 0L

    // Python 初始化比 WebView 加载更早：页面就绪前的事件先缓存，
    // 否则 init() 抛出的 fatal 堆栈、ready 状态会在 about:blank 上丢失。
    private val pendingJs = ArrayDeque<String>()
    private var pageReady = false
    @Volatile private var trustedBridgePage = false
    private var relockOnResume = false
    @Volatile private var readerActive = false
    @Volatile private var readerVolumeKeys = false
    private var readerBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
    private var readerOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    private var readerPreviousBrightness =
        WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
    private var readerPreviousOrientation =
        ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED

    // 下载根目录（书架阅读器用它把图片喂给 WebView；所有路径访问都以此为准）
    @Volatile private var downloadDir: File? = null
    @Volatile private var openAfterRelocate = false
    @Volatile private var downloadDirWarning: String = ""
    private val relocationInFlight = AtomicBoolean(false)
    private val pdfRenderLock = Any()
    private var pdfRenderGeneration = 0L
    private val cancelledLibraryRenderSeqs = mutableSetOf<Int>()

    private class MigrationCopyStats {
        var files = 0
        var bytes = 0L
        var directories = 0
        var skipped = 0
        var conflicts = 0
        var failed = 0
    }

    private data class MigrationDoc(
        val id: String,
        val name: String,
        val mime: String,
        val size: Long
    )

    private class MigrationLimitException(message: String) : Exception(message)

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        applySecureFlag(AppLock.isEnabled(this))
        // 启动密码：锁屏期间不初始化 Python/WebView，解锁后才启动
        if (AppLock.isEnabled(this)) {
            showLockScreen()
        } else {
            initializeApp()
        }
    }

    override fun onResume() {
        super.onResume()
        applySecureFlag(AppLock.isEnabled(this))
        if (relockOnResume) {
            relockOnResume = false
            if (AppLock.isEnabled(this) && ::webView.isInitialized) {
                showLockScreen()
            }
        }
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (readerActive && readerVolumeKeys) {
            val action = when (keyCode) {
                KeyEvent.KEYCODE_VOLUME_DOWN -> "next"
                KeyEvent.KEYCODE_VOLUME_UP -> "previous"
                else -> ""
            }
            if (action.isNotEmpty()) {
                if ((event?.repeatCount ?: 0) == 0) {
                    try {
                        postToJs(
                            JSONObject()
                                .put("kind", "readerKey")
                                .put("action", action)
                                .toString()
                        )
                    } catch (_ignored: Throwable) {
                    }
                }
                return true
            }
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onKeyUp(keyCode: Int, event: KeyEvent?): Boolean {
        if (readerActive && readerVolumeKeys &&
            (keyCode == KeyEvent.KEYCODE_VOLUME_DOWN ||
                keyCode == KeyEvent.KEYCODE_VOLUME_UP)
        ) {
            return true
        }
        return super.onKeyUp(keyCode, event)
    }

    private fun applyReaderSession(
        active: Boolean,
        brightness: Double,
        orientation: String,
        volumeKeys: Boolean
    ) {
        val wasActive = readerActive
        if (active && !wasActive) {
            readerPreviousBrightness = window.attributes.screenBrightness
            readerPreviousOrientation = requestedOrientation
        }
        if (active) {
            readerActive = true
            readerVolumeKeys = volumeKeys
            readerBrightness = if (brightness < 0.0) {
                WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
            } else {
                brightness.toFloat().coerceIn(0.05f, 1.0f)
            }
            readerOrientation = when (orientation.lowercase()) {
                "portrait" -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
                "landscape" -> ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
                else -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            }
            val attrs = window.attributes
            attrs.screenBrightness = readerBrightness
            window.attributes = attrs
            requestedOrientation = readerOrientation
            return
        }
        readerActive = false
        readerVolumeKeys = false
        if (wasActive) {
            val attrs = window.attributes
            attrs.screenBrightness = readerPreviousBrightness
            window.attributes = attrs
            requestedOrientation = readerPreviousOrientation
        }
    }

    override fun onStop() {
        super.onStop()
        if (isFinishing || isChangingConfigurations) return
        if (AppLock.isEnabled(this) && ::webView.isInitialized) {
            relockOnResume = true
        }
    }

    private fun applySecureFlag(enabled: Boolean) {
        if (enabled) {
            window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        } else {
            window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
    }

    private fun defaultDownloadDirectory(): File {
        val downloadRoot = getExternalFilesDir(null) ?: filesDir
        return try {
            File(downloadRoot, "JMComic").canonicalFile
        } catch (t: Throwable) {
            File(downloadRoot, "JMComic").absoluteFile
        }
    }

    private fun isInsideAppDownloadRoot(dir: File): Boolean {
        return try {
            val appRoot = (getExternalFilesDir(null) ?: filesDir).canonicalFile
            val target = dir.canonicalFile
            target == appRoot ||
                target.path.startsWith(appRoot.path + File.separator)
        } catch (t: Throwable) {
            false
        }
    }

    private fun canUseDownloadDirectory(dir: File): Boolean {
        if (isInsideAppDownloadRoot(dir)) return true
        return when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.R ->
                Environment.isExternalStorageManager()
            Build.VERSION.SDK_INT == Build.VERSION_CODES.Q -> true
            else -> checkSelfPermission(
                Manifest.permission.WRITE_EXTERNAL_STORAGE
            ) == PackageManager.PERMISSION_GRANTED
        }
    }

    private fun resolveInitialDownloadDir(): File {
        val fallback = defaultDownloadDirectory()
        val saved = getSharedPreferences(PREFS_SETTINGS, MODE_PRIVATE)
            .getString(PREF_DOWNLOAD_DIR, null)
            ?.trim()
            .orEmpty()
        if (saved.isEmpty()) return fallback
        return try {
            val dir = File(saved).canonicalFile
            if (canUseDownloadDirectory(dir) &&
                (dir.isDirectory || dir.mkdirs())
            ) {
                dir
            } else {
                downloadDirWarning =
                    "原下载目录当前无法访问，已临时使用应用专属目录。" +
                    "请到“下载设置”重新选择目录并授予权限；原文件没有被删除。"
                fallback
            }
        } catch (t: Throwable) {
            downloadDirWarning =
                "原下载目录当前无法访问，已临时使用应用专属目录。" +
                "请到“下载设置”重新选择目录并授予权限；原文件没有被删除。"
            fallback
        }
    }

    private fun initializeApp() {
        // Chaquopy 初始化（manifest 里用的是 PyApplication，一般已经启动过了）
        if (!Python.isStarted()) {
            Python.start(AndroidPlatform(this))
        }

        // Python 侧回调出口：Python 调 emitter.emit(json) → 这里切回主线程喂给 JS，
        // 同时驱动前台服务，避免 App 退到后台后下载被系统回收。
        val emitter = PyEmitter { json -> onPythonEvent(json) }

        // 默认仍使用应用专属外部目录；用户主动选择后，可持久化到“下载”等
        // 本机公共目录。公共目录在 Android 11+ 需要“所有文件访问”授权。
        val initialDownloadDir = resolveInitialDownloadDir()
        val downloadDirPath = initialDownloadDir.absolutePath
        downloadDir = initialDownloadDir

        // init() 里要导入 jmcomic / 探测依赖，在低端机上可能耗时 1~3 秒；
        // 放后台线程，避免主线程卡住导致启动黑屏或 ANR。
        // 期间产生的事件由 postToJs 缓存，页面就绪后再补发。
        Thread {
            try {
                val module = Python.getInstance().getModule("android_bridge")
                module.callAttr("init", emitter, downloadDirPath, filesDir.absolutePath)
                bridge = module
            } catch (t: Throwable) {
                Log.e(TAG, "Python init failed", t)
                bridge = null
                // 关键：把真实异常回传到 App 日志，否则用户只能看到一句
                // 「Python 初始化失败」，真机上无法排查。
                postToJs(
                    JSONObject()
                        .put("kind", "fatal")
                        .put("message", "Python 初始化失败：\n" +
                                t.javaClass.name + ": " + (t.message ?: "") + "\n\n" +
                                t.stackTraceToString())
                        .toString()
                )
            }
        }.start()

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = true
            settings.allowContentAccess = false
            settings.allowFileAccessFromFileURLs = false
            settings.allowUniversalAccessFromFileURLs = false
            settings.loadWithOverviewMode = true
            settings.useWideViewPort = true
            // 与主题底色一致：insets 留白 / 加载瞬间不闪白
            setBackgroundColor(0xFF0D1210.toInt())
        }
        // Android 15+ 强制 edge-to-edge：WebView 会顶到状态栏/导航栏下面，
        // 排行榜顶部的日/周/月选项被状态栏挡住就是这个问题。
        // 这里把系统栏 inset 变成 WebView 的内边距（CSS env() 在 Android 上是 0）。
        ViewCompat.setOnApplyWindowInsetsListener(webView) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
        webView.addJavascriptInterface(JsApi(), "Android")
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val url = request?.url ?: return true
                // 顶栏导航只允许应用入口。jmcomic.local 只作为图片等子资源
                // 经 shouldInterceptRequest 提供，不能把自身加载成顶层页面。
                val target = url.toString()
                if (target == APP_URL || target.startsWith(APP_URL + "#")) {
                    return false
                }
                return true
            }

            override fun onPageStarted(
                view: WebView?,
                url: String?,
                favicon: Bitmap?
            ) {
                super.onPageStarted(view, url, favicon)
                trustedBridgePage = url == APP_URL ||
                    (url != null && url.startsWith(APP_URL + "#"))
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                // 页面脚本已经执行，先把 Python 初始化期间缓存的事件补发
                if (trustedBridgePage) flushPendingJs()
            }

            override fun shouldInterceptRequest(
                view: WebView?, request: WebResourceRequest?
            ): WebResourceResponse? {
                // 书架阅读器：把 https://jmcomic.local/<相对路径> 映射到下载目录内的文件
                val url = request?.url ?: return null
                if (!"jmcomic.local".equals(url.host, ignoreCase = true)) return null
                return serveLocalFile(url.path ?: "")
            }
        }
        setContentView(webView)
        webView.loadUrl(APP_URL)
    }

    // ------------------------------------------------------------------
    //  启动密码锁 UI
    // ------------------------------------------------------------------
    private val COLOR_BG = 0xFF0D1210.toInt()
    private val COLOR_BG_TOP = 0xFF19211D.toInt()
    private val COLOR_BG_BOTTOM = 0xFF090E0B.toInt()
    private val COLOR_FIELD = 0xFF0F1512.toInt()
    private val COLOR_PAPER = 0xFFF2EADB.toInt()
    private val COLOR_MUTED = 0xFFA7B0A6.toInt()
    private val COLOR_HINT = 0xFF87948B.toInt()
    private val COLOR_COPPER = 0xFF8FCAAE.toInt()
    private val COLOR_COPPER_DK = 0xFF6FAD91.toInt()
    private val COLOR_COPPER_LT = 0xFFB9E4CF.toInt()
    private val COLOR_INK = 0xFF0C1410.toInt()
    private val COLOR_DANGER = 0xFFE08B7E.toInt()
    private val COLOR_BORDER = 0x33F2EADB.toInt()

    private fun dp(value: Int): Int =
        (value * resources.displayMetrics.density).toInt()

    private fun roundedDrawable(fill: Int, radiusDp: Int,
                                stroke: Int? = null): GradientDrawable =
        GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            setColor(fill)
            cornerRadius = dp(radiusDp).toFloat()
            if (stroke != null) setStroke(dp(1), stroke)
        }

    /** 墨巷书屋 · 夜读锁屏：与 WebView 同一深墨青底色，垂直渐变 + 深色输入井 */
    private fun lockBackground(): GradientDrawable =
        GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            intArrayOf(COLOR_BG_TOP, 0xFF0D1210.toInt(), COLOR_BG_BOTTOM)
        ).apply {
            shape = GradientDrawable.RECTANGLE
        }

    private fun primaryPill(): GradientDrawable =
        GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            intArrayOf(COLOR_COPPER_LT, COLOR_COPPER, COLOR_COPPER_DK)
        ).apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(999).toFloat()
            setStroke(dp(1), 0x33FFFFFF)
        }

    private fun themeEditText(hintText: String, secret: Boolean = true): EditText =
        EditText(this).apply {
            hint = hintText
            inputType = if (secret)
                InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            else
                InputType.TYPE_CLASS_TEXT
            isSingleLine = true
            setTextColor(COLOR_PAPER)
            setHintTextColor(COLOR_HINT)
            background = roundedDrawable(COLOR_FIELD, 16, COLOR_BORDER)
            setPadding(dp(14), dp(12), dp(14), dp(12))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(10) }
        }

    private fun dialogBox(vararg views: View): LinearLayout =
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(6), dp(20), 0)
            views.forEach { addView(it) }
        }

    private fun showLockScreen() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            background = lockBackground()
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            v.setPadding(dp(28), dp(28) + bars.top,
                         dp(28), dp(28) + bars.bottom)
            insets
        }
        root.addView(TextView(this).apply {
            text = "JM-Aimlabs"
            textSize = 28f
            setTextColor(COLOR_PAPER)
            gravity = Gravity.CENTER
            setTypeface(typeface, Typeface.BOLD)
        })
        root.addView(TextView(this).apply {
            text = "输入启动密码"
            textSize = 14f
            setTextColor(COLOR_MUTED)
            gravity = Gravity.CENTER
            setPadding(0, dp(10), 0, dp(26))
        })
        val input = EditText(this).apply {
            hint = "启动密码"
            inputType = InputType.TYPE_CLASS_TEXT or
                InputType.TYPE_TEXT_VARIATION_PASSWORD
            isSingleLine = true
            setTextColor(COLOR_PAPER)
            setHintTextColor(COLOR_HINT)
            background = roundedDrawable(COLOR_FIELD, 16, COLOR_BORDER)
            setPadding(dp(16), dp(14), dp(16), dp(14))
            setImeOptions(EditorInfo.IME_ACTION_DONE)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }
        root.addView(input)
        val error = TextView(this).apply {
            setTextColor(COLOR_DANGER)
            textSize = 13f
            visibility = View.GONE
            setPadding(dp(4), dp(8), dp(4), 0)
        }
        root.addView(error)
        val unlock = Button(this).apply {
            text = "解锁"
            textSize = 16f
            setTextColor(COLOR_INK)
            background = primaryPill()
            setPadding(dp(16), dp(13), dp(16), dp(13))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(20) }
        }
        root.addView(unlock)
        val forgot = TextView(this).apply {
            text = "忘记密码？"
            textSize = 13f
            setTextColor(COLOR_COPPER)
            gravity = Gravity.CENTER
            setPadding(0, dp(18), 0, 0)
        }
        root.addView(forgot)

        setContentView(root)
        unlock.setOnClickListener { attemptUnlock(input, error) }
        input.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_DONE) {
                attemptUnlock(input, error)
                true
            } else {
                false
            }
        }
        forgot.setOnClickListener { showRecoveryDialog() }
        input.requestFocus()
    }

    private fun attemptUnlock(input: EditText, error: TextView) {
        val value = input.text.toString()
        if (value.isEmpty()) {
            error.text = "请输入启动密码"
            error.visibility = View.VISIBLE
            return
        }
        if (AppLock.verifyPassword(this, value)) {
            error.visibility = View.GONE
            showUnlockedContent()
        } else {
            error.text = "密码错误，请重试"
            error.visibility = View.VISIBLE
            input.setText("")
            input.requestFocus()
        }
    }

    private fun showUnlockedContent() {
        if (::webView.isInitialized) {
            (webView.parent as? ViewGroup)?.removeView(webView)
            setContentView(webView)
        } else {
            initializeApp()
        }
    }

    private fun showRecoveryDialog() {
        val input = themeEditText("恢复密钥（XXXX-XXXX-XXXX）", secret = false)
        val box = dialogBox(
            input,
            TextView(this).apply {
                text = "恢复密钥只在设置密码时显示一次。如果它也丢失，" +
                    "只能清除应用数据/卸载重装，没有后门。"
                textSize = 12f
                setTextColor(COLOR_HINT)
                setPadding(0, dp(10), 0, 0)
            }
        )
        val dialog = AlertDialog.Builder(this)
            .setTitle("忘记密码")
            .setView(box)
            .setNegativeButton("取消", null)
            .setPositiveButton("验证", null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE)
                .setOnClickListener {
                    if (AppLock.verifyRecovery(this, input.text.toString())) {
                        dialog.dismiss()
                        showResetPasswordDialog()
                    } else {
                        input.error = "恢复密钥不正确"
                        input.requestFocus()
                    }
                }
        }
        dialog.show()
    }

    private fun showResetPasswordDialog() {
        val pwd = themeEditText("新密码（至少 4 位）")
        val confirm = themeEditText("再次输入新密码")
        val dialog = AlertDialog.Builder(this)
            .setTitle("设置新密码")
            .setView(dialogBox(pwd, confirm))
            .setNegativeButton("取消", null)
            .setPositiveButton("保存", null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE)
                .setOnClickListener {
                    val a = pwd.text.toString()
                    val b = confirm.text.toString()
                    if (a.length < 4) {
                        pwd.error = "至少 4 位"
                        return@setOnClickListener
                    }
                    if (a != b) {
                        confirm.error = "两次输入不一致"
                        return@setOnClickListener
                    }
                    val key = AppLock.setPassword(this, a)
                    dialog.dismiss()
                    showRecoveryKeyDialog(key) {
                        applySecureFlag(true)
                        Toast.makeText(
                            this, "密码已重置", Toast.LENGTH_SHORT
                        ).show()
                        showUnlockedContent()
                    }
                }
        }
        dialog.show()
    }

    private fun showSetupDialog() {
        if (AppLock.isEnabled(this)) {
            showChangeDialog()
            return
        }
        val pwd = themeEditText("启动密码（至少 4 位）")
        val confirm = themeEditText("再次输入启动密码")
        val dialog = AlertDialog.Builder(this)
            .setTitle("开启启动密码")
            .setView(dialogBox(pwd, confirm))
            .setNegativeButton("取消") { _, _ -> emitAppLock(false) }
            .setPositiveButton("开启", null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE)
                .setOnClickListener {
                    val a = pwd.text.toString()
                    val b = confirm.text.toString()
                    if (a.length < 4) {
                        pwd.error = "至少 4 位"
                        return@setOnClickListener
                    }
                    if (a != b) {
                        confirm.error = "两次输入不一致"
                        return@setOnClickListener
                    }
                    val key = AppLock.setPassword(this, a)
                    applySecureFlag(true)
                    dialog.dismiss()
                    showRecoveryKeyDialog(key) { emitAppLock(true) }
                }
        }
        dialog.setOnCancelListener { emitAppLock(false) }
        dialog.show()
    }

    private fun showDisableDialog() {
        if (!AppLock.isEnabled(this)) {
            emitAppLock(false)
            return
        }
        val pwd = themeEditText("当前启动密码")
        val dialog = AlertDialog.Builder(this)
            .setTitle("关闭启动密码")
            .setView(dialogBox(pwd))
            .setNegativeButton("取消") { _, _ -> emitAppLock(true) }
            .setPositiveButton("关闭", null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE)
                .setOnClickListener {
                    if (AppLock.verifyPassword(this, pwd.text.toString())) {
                        AppLock.disable(this)
                        applySecureFlag(false)
                        dialog.dismiss()
                        emitAppLock(false)
                        Toast.makeText(
                            this, "启动密码已关闭", Toast.LENGTH_SHORT
                        ).show()
                    } else {
                        pwd.error = "密码错误"
                        pwd.requestFocus()
                    }
                }
        }
        dialog.setOnCancelListener { emitAppLock(true) }
        dialog.show()
    }

    private fun showChangeDialog() {
        if (!AppLock.isEnabled(this)) {
            showSetupDialog()
            return
        }
        val current = themeEditText("当前启动密码")
        val pwd = themeEditText("新密码（至少 4 位）")
        val confirm = themeEditText("再次输入新密码")
        val dialog = AlertDialog.Builder(this)
            .setTitle("修改启动密码")
            .setView(dialogBox(current, pwd, confirm))
            .setNegativeButton("取消", null)
            .setPositiveButton("保存", null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE)
                .setOnClickListener {
                    if (!AppLock.verifyPassword(this, current.text.toString())) {
                        current.error = "密码错误"
                        current.requestFocus()
                        return@setOnClickListener
                    }
                    val a = pwd.text.toString()
                    val b = confirm.text.toString()
                    if (a.length < 4) {
                        pwd.error = "至少 4 位"
                        return@setOnClickListener
                    }
                    if (a != b) {
                        confirm.error = "两次输入不一致"
                        return@setOnClickListener
                    }
                    val key = AppLock.setPassword(this, a)
                    applySecureFlag(true)
                    dialog.dismiss()
                    showRecoveryKeyDialog(key) { emitAppLock(true) }
                }
        }
        dialog.show()
    }

    private fun showRecoveryKeyDialog(recoveryKey: String, onDone: () -> Unit) {
        val keyView = TextView(this).apply {
            text = recoveryKey
            textSize = 22f
            setTextColor(COLOR_COPPER)
            setTypeface(Typeface.MONOSPACE, Typeface.BOLD)
            gravity = Gravity.CENTER
            setTextIsSelectable(true)
            setPadding(dp(12), dp(14), dp(12), dp(14))
            background = roundedDrawable(COLOR_FIELD, 10, COLOR_BORDER)
        }
        val box = dialogBox(
            keyView,
            TextView(this).apply {
                text = "恢复密钥只显示这一次。忘记密码时需要它；" +
                    "如果它也丢失，只能清除应用数据/卸载重装。"
                textSize = 12f
                setTextColor(COLOR_HINT)
                setPadding(0, dp(12), 0, 0)
            }
        )
        AlertDialog.Builder(this)
            .setTitle("请保存恢复密钥")
            .setView(box)
            .setCancelable(false)
            .setNegativeButton("复制") { _, _ ->
                try {
                    val cm = getSystemService(Context.CLIPBOARD_SERVICE)
                        as ClipboardManager
                    cm.setPrimaryClip(
                        ClipData.newPlainText("JM-Aimlabs recovery key", recoveryKey)
                    )
                    Toast.makeText(this, "恢复密钥已复制", Toast.LENGTH_SHORT).show()
                } catch (t: Throwable) {
                }
                onDone()
            }
            .setPositiveButton("我已保存") { _, _ -> onDone() }
            .show()
    }

    private fun emitAppLock(enabled: Boolean) {
        try {
            postToJs(
                JSONObject()
                    .put("kind", "appLock")
                    .put("enabled", enabled)
                    .toString()
            )
        } catch (t: Throwable) {
        }
    }

    /** JS → Kotlin 入口。立即返回，结果通过 window.jmOnEvent 异步回推。 */
    inner class JsApi {
        @JavascriptInterface
        fun call(payload: String) {
            if (!trustedBridgePage) return
            val module = bridge
            if (module == null) {
                postToJs(
                    JSONObject()
                        .put("kind", "error")
                        .put("message", "Python 初始化失败，请查看 logcat（tag: $TAG）")
                        .toString()
                )
                return
            }
            Thread {
                try {
                    module.callAttr("handle", payload)
                } catch (t: Throwable) {
                    Log.e(TAG, "handle() failed", t)
                    try {
                        postToJs(
                            JSONObject()
                                .put("kind", "error")
                                .put("message", "本地处理失败，请稍后重试")
                                .toString()
                        )
                    } catch (ignore: Throwable) {
                        // 忽略二次异常
                    }
                }
            }.start()
        }

        @JavascriptInterface
        fun isReady(): Boolean = trustedBridgePage && bridge != null

        @JavascriptInterface
        fun haptic() {
            if (!trustedBridgePage) return
            main.post {
                webView.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
            }
        }

        @JavascriptInterface
        fun cancelLibraryRender(seq: Int) {
            if (!trustedBridgePage) return
            cancelPdfRender(seq)
        }

        /** 当前安装包的版本名，启动日志 / 设置页用它区分不同修复包。 */
        @JavascriptInterface
        fun appVersion(): String {
            if (!trustedBridgePage) return ""
            return try {
                this@MainActivity.packageManager
                    .getPackageInfo(this@MainActivity.packageName, 0)
                    .versionName ?: ""
            } catch (t: Throwable) {
                ""
            }
        }

        @JavascriptInterface
        fun isAppLockEnabled(): Boolean =
            trustedBridgePage && AppLock.isEnabled(this@MainActivity)

        @JavascriptInterface
        fun requestAppLockSetup() {
            if (!trustedBridgePage) return
            main.post { showSetupDialog() }
        }

        @JavascriptInterface
        fun requestAppLockDisable() {
            if (!trustedBridgePage) return
            main.post { showDisableDialog() }
        }

        @JavascriptInterface
        fun requestAppLockChange() {
            if (!trustedBridgePage) return
            main.post { showChangeDialog() }
        }

        /** 设置/书架里的「下载目录」按钮：用系统文件管理器打开下载目录。 */
        @JavascriptInterface
        fun openDownloadFolder() {
            if (!trustedBridgePage) return
            val dir = downloadDir
            main.post {
                if (dir == null || !dir.exists()) {
                    Toast.makeText(this@MainActivity, "下载目录不存在", Toast.LENGTH_SHORT).show()
                } else if (isInsideAppDownloadRoot(dir)) {
                    // Android/data 对其他应用不可见，先迁移到系统“下载/JMComic”，
                    // 再直接打开系统 DocumentsUI 的精确目录。
                    beginOpenPublicDownloadFolder()
                } else if (!openFolderWithSystem(dir)) {
                    // 极少数自定义目录仍可能没有对应文件管理器，保留应用内
                    // 全屏目录页作为最后兜底，不弹第二个原生窗口。
                    postDownloadFolderBrowser("")
                }
            }
        }

        @JavascriptInterface
        fun browseDownloadFolder(relativePath: String) {
            if (!trustedBridgePage) return
            main.post { postDownloadFolderBrowser(relativePath) }
        }

        @JavascriptInterface
        fun openDownloadFile(relativePath: String) {
            if (!trustedBridgePage) return
            val root = downloadDir ?: return
            val file = resolveDownloadEntry(root, relativePath) ?: return
            main.post { openWithSystemFile(file) }
        }

        @JavascriptInterface
        fun chooseDownloadFolder() {
            if (!trustedBridgePage) return
            main.post { beginChooseDownloadFolder() }
        }

        /** 数据迁移：选择旧版数据所在目录，复制到当前目录后重建书架。 */
        @JavascriptInterface
        fun requestMigrationFolder() {
            if (!trustedBridgePage) return
            main.post { launchMigrationFolderPicker() }
        }

        /**
         * 阅读器窗口状态：亮度只覆盖当前 Activity，退出阅读器即恢复；
         * 方向同样在退出时恢复。音量键翻页只在阅读器打开时拦截。
         */
        @JavascriptInterface
        fun setReaderSession(
            active: Boolean,
            brightness: Double,
            orientation: String,
            volumeKeys: Boolean
        ) {
            if (!trustedBridgePage) return
            main.post {
                try {
                    applyReaderSession(
                        active, brightness, orientation, volumeKeys)
                } catch (_ignored: Throwable) {
                }
            }
        }
    }

    /**
     * 用系统文件管理器打开下载目录，返回是否成功交给系统。
     * 各厂商文件管理器对「打开目录」的支持度不一：先试 resource/folder，
     * 再试 inode/directory；都失败时由调用方决定是否回退应用内目录浏览器。
     */
    private fun openFolderWithSystem(dir: File): Boolean {
        if (openInDocumentsUi(dir)) return true
        val uri = try {
            FileProvider.getUriForFile(this, "$packageName.fileprovider", dir)
        } catch (t: Throwable) {
            null
        }
        if (uri != null) {
            for (mime in arrayOf("resource/folder", "inode/directory")) {
                val intent = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(uri, mime)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                try {
                    startActivity(intent)
                    return true
                } catch (ignored: Throwable) {
                    // 尝试下一种 MIME
                }
            }
        }
        return false
    }

    private fun openInDocumentsUi(dir: File): Boolean {
        val documentId = try {
            val externalRoot = Environment.getExternalStorageDirectory().canonicalFile
            val target = dir.canonicalFile
            if (target != externalRoot &&
                !target.path.startsWith(externalRoot.path + File.separator)
            ) {
                return false
            }
            val relative = if (target == externalRoot) {
                ""
            } else {
                target.relativeTo(externalRoot).invariantSeparatorsPath
            }
            if (relative.isEmpty()) "primary:" else "primary:$relative"
        } catch (t: Throwable) {
            return false
        }
        val documentUri = DocumentsContract.buildDocumentUri(
            "com.android.externalstorage.documents", documentId
        )
        val probe = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(documentUri, "vnd.android.document/directory")
        }
        val handler = try {
            packageManager.queryIntentActivities(
                probe, PackageManager.MATCH_DEFAULT_ONLY
            ).firstOrNull {
                it.activityInfo.packageName.contains(
                    "documentsui", ignoreCase = true
                )
            }
        } catch (t: Throwable) {
            null
        } ?: return false
        val intent = Intent(probe).apply {
            setClassName(
                handler.activityInfo.packageName,
                handler.activityInfo.name
            )
            putExtra(DocumentsContract.EXTRA_INITIAL_URI, documentUri)
            addFlags(
                Intent.FLAG_GRANT_READ_URI_PERMISSION or
                    Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_CLEAR_TASK
            )
        }
        return try {
            startActivity(intent)
            true
        } catch (t: Throwable) {
            false
        }
    }

    private fun publicDownloadDirectory(): File =
        File(Environment.getExternalStorageDirectory(), "Download/JMComic")

    private fun hasPublicDownloadAccess(): Boolean {
        return when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.R ->
                Environment.isExternalStorageManager()
            Build.VERSION.SDK_INT <= Build.VERSION_CODES.P ->
                checkSelfPermission(
                    Manifest.permission.WRITE_EXTERNAL_STORAGE
                ) == PackageManager.PERMISSION_GRANTED
            else -> true
        }
    }

    private fun beginOpenPublicDownloadFolder() {
        if (!hasPublicDownloadAccess()) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val intent = Intent(
                    Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                    Uri.parse("package:$packageName")
                )
                try {
                    startActivityForResult(
                        intent, REQUEST_CODE_OPEN_PUBLIC_DOWNLOAD
                    )
                } catch (t: Throwable) {
                    try {
                        startActivityForResult(
                            Intent(
                                Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION
                            ),
                            REQUEST_CODE_OPEN_PUBLIC_DOWNLOAD
                        )
                    } catch (ignored: Throwable) {
                        emitDownloadDirError(
                            "无法打开“所有文件访问”授权页"
                        )
                    }
                }
            } else {
                requestPermissions(
                    arrayOf(
                        Manifest.permission.WRITE_EXTERNAL_STORAGE,
                        Manifest.permission.READ_EXTERNAL_STORAGE
                    ),
                    REQUEST_CODE_LEGACY_OPEN_PUBLIC
                )
            }
            return
        }
        migrateAndOpenPublicDownloadFolder()
    }

    private fun migrateAndOpenPublicDownloadFolder() {
        val target = publicDownloadDirectory()
        try {
            if (!target.isDirectory && !target.mkdirs()) {
                throw IllegalStateException("无法创建公共下载目录")
            }
            if (!target.canWrite()) {
                throw IllegalStateException("公共下载目录不可写")
            }
        } catch (t: Throwable) {
            emitDownloadDirError(t.message ?: "无法使用系统下载目录")
            return
        }
        invokeRelocateDownloadDir(target, migrate = true, openAfter = true)
    }

    private fun isSameOrInside(root: File, target: File): Boolean {
        return try {
            val r = root.canonicalFile
            val t = target.canonicalFile
            t == r || t.path.startsWith(r.path + File.separator)
        } catch (t: Throwable) {
            false
        }
    }

    private fun openWithSystemFile(file: File) {
        if (!file.isFile) return
        val uri = try {
            FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
        } catch (t: Throwable) {
            Toast.makeText(this, "无法共享该文件", Toast.LENGTH_SHORT).show()
            return
        }
        val ext = file.extension.lowercase()
        val mime = android.webkit.MimeTypeMap.getSingleton()
            .getMimeTypeFromExtension(ext) ?: "application/octet-stream"
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, mime)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        try {
            startActivity(intent)
        } catch (t: Throwable) {
            Toast.makeText(this, "没有可打开该文件的应用", Toast.LENGTH_SHORT).show()
        }
    }

    private fun resolveDownloadEntry(root: File, relativePath: String): File? {
        return try {
            val safeRoot = root.canonicalFile
            val relative = relativePath.trim()
                .replace('\\', '/')
                .trimStart('/')
            val target = if (relative.isEmpty()) {
                safeRoot
            } else {
                File(safeRoot, relative).canonicalFile
            }
            if (target != safeRoot &&
                !target.path.startsWith(safeRoot.path + File.separator)
            ) {
                null
            } else {
                target
            }
        } catch (t: Throwable) {
            null
        }
    }

    private fun relativeDownloadPath(root: File, target: File): String {
        return try {
            val relative = target.canonicalFile.relativeTo(root.canonicalFile)
            if (relative.path == ".") "" else relative.invariantSeparatorsPath
        } catch (t: Throwable) {
            ""
        }
    }

    private fun postDownloadFolderBrowser(relativePath: String) {
        val root = downloadDir
        val current = root?.let { resolveDownloadEntry(it, relativePath) }
        if (root == null || current == null || !current.isDirectory) {
            postToJs(
                JSONObject()
                    .put("kind", "downloadFolderError")
                    .put("message", "下载目录不存在或不可访问")
                    .toString()
            )
            return
        }
        val entries = try {
            (current.listFiles() ?: emptyArray()).sortedWith(
                compareByDescending<File> { it.isDirectory }
                    .thenBy { it.name.lowercase() }
            )
        } catch (t: Throwable) {
            emptyList<File>()
        }
        val rows = JSONArray()
        entries.forEach { entry ->
            val item = JSONObject()
                .put("name", entry.name)
                .put("relativePath", relativeDownloadPath(root, entry))
                .put("directory", entry.isDirectory)
            if (!entry.isDirectory) item.put("size", entry.length())
            rows.put(item)
        }
        val normalized = relativeDownloadPath(root, current)
        val parent = if (normalized.isEmpty()) {
            ""
        } else {
            relativeDownloadPath(root, current.parentFile ?: root)
        }
        postToJs(
            JSONObject()
                .put("kind", "downloadFolderBrowser")
                .put("path", current.absolutePath)
                .put("relativePath", normalized)
                .put("parentPath", parent)
                .put("entries", rows)
                .toString()
        )
    }

    private fun beginChooseDownloadFolder() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R &&
            !Environment.isExternalStorageManager()
        ) {
            val intent = Intent(
                Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                Uri.parse("package:$packageName")
            )
            try {
                startActivityForResult(
                    intent, REQUEST_CODE_ALL_FILES_ACCESS
                )
            } catch (t: Throwable) {
                try {
                    startActivityForResult(
                        Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION),
                        REQUEST_CODE_ALL_FILES_ACCESS
                    )
                } catch (ignored: Throwable) {
                    emitDownloadDirError("无法打开“所有文件访问”授权页")
                }
            }
            return
        }
        if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P &&
            checkSelfPermission(
                Manifest.permission.WRITE_EXTERNAL_STORAGE
            ) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(
                arrayOf(
                    Manifest.permission.WRITE_EXTERNAL_STORAGE,
                    Manifest.permission.READ_EXTERNAL_STORAGE
                ),
                REQUEST_CODE_LEGACY_STORAGE
            )
            return
        }
        launchDownloadFolderPicker()
    }

    private fun launchDownloadFolderPicker() {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
            addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
        }
        try {
            startActivityForResult(intent, REQUEST_CODE_DOWNLOAD_TREE)
        } catch (t: Throwable) {
            emitDownloadDirError("无法打开系统目录选择器")
        }
    }

    private fun resolveTreeDirectory(treeUri: Uri): File? {
        if (!treeUri.authority.orEmpty().contains("externalstorage.documents")) {
            return null
        }
        val docId = try {
            DocumentsContract.getTreeDocumentId(treeUri)
        } catch (t: Throwable) {
            return null
        }
        val pieces = docId.split(":", limit = 2)
        val volumeId = pieces.getOrNull(0).orEmpty().lowercase()
        val relative = Uri.decode(pieces.getOrNull(1).orEmpty()).trim('/')
        val volumeRoot = when {
            volumeId == "primary" -> Environment.getExternalStorageDirectory()
            volumeId.isNotEmpty() && volumeId.matches(Regex("[A-Za-z0-9_-]+")) ->
                File("/storage", volumeId)
            else -> return null
        }
        if (!volumeRoot.exists() || !volumeRoot.isDirectory) return null
        return try {
            val root = volumeRoot.canonicalFile
            val target = (if (relative.isEmpty()) root else File(root, relative))
                .canonicalFile
            if (!isSameOrInside(root, target)) return null
            if (!target.exists() && !target.mkdirs()) return null
            if (!target.isDirectory || !target.canWrite()) return null
            target
        } catch (t: Throwable) {
            null
        }
    }

    private fun confirmDownloadDirectory(target: File) {
        val current = try { downloadDir?.canonicalFile } catch (t: Throwable) { null }
        if (current == target) {
            Toast.makeText(this, "已经是当前下载目录", Toast.LENGTH_SHORT).show()
            postToJs(JSONObject().put("kind", "downloadDirCancelled").toString())
            return
        }
        if (current != null && (
                target.path.startsWith(current.path + File.separator) ||
                    current.path.startsWith(target.path + File.separator)
                )
        ) {
            emitDownloadDirError("新旧下载目录不能互相包含，请选择独立文件夹")
            return
        }
        val hasCurrentFiles = try {
            current != null && (current.listFiles()?.isNotEmpty() == true)
        } catch (t: Throwable) {
            false
        }
        if (!hasCurrentFiles) {
            invokeRelocateDownloadDir(target, migrate = false)
            return
        }
        val dialog = AlertDialog.Builder(this)
            .setTitle("切换下载目录")
            .setMessage(
                "新目录：\n${target.absolutePath}\n\n" +
                    "“迁移并切换”会把当前下载、封面和在线阅读缓存移动到新目录，" +
                    "完成后自动更新书架。"
            )
            .setPositiveButton("迁移并切换") { _, _ ->
                invokeRelocateDownloadDir(target, migrate = true)
            }
            .setNeutralButton("仅切换") { _, _ ->
                invokeRelocateDownloadDir(target, migrate = false)
            }
            .setNegativeButton("取消") { _, _ ->
                postToJs(
                    JSONObject().put("kind", "downloadDirCancelled").toString()
                )
            }
            .create()
        dialog.setOnCancelListener {
            postToJs(JSONObject().put("kind", "downloadDirCancelled").toString())
        }
        dialog.show()
    }

    private fun invokeRelocateDownloadDir(
        target: File,
        migrate: Boolean,
        openAfter: Boolean = false
    ) {
        if (!relocationInFlight.compareAndSet(false, true)) {
            postToJs(
                JSONObject()
                    .put("kind", "downloadDirBusy")
                    .put("message", "正在迁移已有下载，请稍候")
                    .toString()
            )
            return
        }
        cancelPdfRender(-1)
        openAfterRelocate = openAfter
        postToJs(
            JSONObject()
                .put("kind", "downloadDirChanging")
                .put("path", target.absolutePath)
                .put("message", if (migrate) "正在迁移已有下载…" else "正在切换下载目录…")
                .toString()
        )
        Thread {
            try {
                val module = bridge
                    ?: throw IllegalStateException("Python 尚未初始化，请稍后重试")
                module.callAttr(
                    "relocate_download_dir", target.absolutePath, migrate
                )
                val changed = target.canonicalFile
                if (!changed.isDirectory) {
                    throw IllegalStateException("切换后的下载目录不存在")
                }
                downloadDir = changed
                val persisted = getSharedPreferences(
                    PREFS_SETTINGS, MODE_PRIVATE
                ).edit()
                    .putString(PREF_DOWNLOAD_DIR, changed.absolutePath)
                    .commit()
                if (!persisted) {
                    throw IllegalStateException("无法保存下载目录设置")
                }
                if (migrate) {
                    try {
                        module.callAttr("finalize_download_dir_relocation")
                    } catch (finalizeError: Throwable) {
                        // 新目录已经生效；旧副本清理失败时保留现场，启动后会续清。
                        Log.w(
                            TAG,
                            "finalize download dir relocation failed",
                            finalizeError
                        )
                    }
                }
            } catch (t: Throwable) {
                openAfterRelocate = false
                Log.e(TAG, "relocate download dir failed", t)
                emitDownloadDirError(t.message ?: "更改下载目录失败，请稍后重试")
            } finally {
                relocationInFlight.set(false)
            }
        }.start()
    }

    private fun emitDownloadDirError(message: String) {
        postToJs(
            JSONObject()
                .put("kind", "downloadDirError")
                .put("message", message)
                .toString()
        )
    }

    private fun launchMigrationFolderPicker() {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
        }
        try {
            startActivityForResult(intent, REQUEST_CODE_MIGRATE_TREE)
        } catch (t: Throwable) {
            postToJs(
                JSONObject()
                    .put("kind", "migrationCopyDone")
                    .put("ok", false)
                    .put("message", "无法打开系统目录选择器")
                    .toString()
            )
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQUEST_CODE_LEGACY_OPEN_PUBLIC) {
            if (grantResults.isNotEmpty() &&
                grantResults[0] == PackageManager.PERMISSION_GRANTED
            ) {
                migrateAndOpenPublicDownloadFolder()
            } else {
                emitDownloadDirError(
                    "未授予存储权限，无法打开系统下载文件夹"
                )
            }
            return
        }
        if (requestCode != REQUEST_CODE_LEGACY_STORAGE) return
        if (grantResults.isNotEmpty() &&
            grantResults[0] == PackageManager.PERMISSION_GRANTED
        ) {
            launchDownloadFolderPicker()
        } else {
            emitDownloadDirError("未授予存储权限，无法选择公共下载目录")
        }
    }

    @Deprecated("Uses the platform activity result callback for folder picking")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQUEST_CODE_OPEN_PUBLIC_DOWNLOAD) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R &&
                Environment.isExternalStorageManager()
            ) {
                migrateAndOpenPublicDownloadFolder()
            } else {
                emitDownloadDirError(
                    "未授予“所有文件访问”权限，无法打开系统下载文件夹"
                )
            }
            return
        }
        if (requestCode == REQUEST_CODE_ALL_FILES_ACCESS) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R &&
                Environment.isExternalStorageManager()
            ) {
                launchDownloadFolderPicker()
            } else {
                emitDownloadDirError("未授予“所有文件访问”权限，无法使用公共下载目录")
            }
            return
        }
        if (requestCode == REQUEST_CODE_DOWNLOAD_TREE) {
            val uri = data?.data
            if (resultCode != Activity.RESULT_OK || uri == null) {
                postToJs(
                    JSONObject().put("kind", "downloadDirCancelled").toString()
                )
                return
            }
            try {
                contentResolver.takePersistableUriPermission(
                    uri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION or
                        Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                )
            } catch (ignored: Throwable) {
                // 本应用使用已授权路径对应的 File 对象，不依赖 URI 会话。
            }
            val target = resolveTreeDirectory(uri)
            if (target == null) {
                emitDownloadDirError("只能选择本机存储中的文件夹，不支持网盘或系统虚拟目录")
            } else {
                confirmDownloadDirectory(target)
            }
            return
        }
        if (requestCode != REQUEST_CODE_MIGRATE_TREE) return
        val treeUri = data?.data
        if (resultCode != Activity.RESULT_OK || treeUri == null) {
            postToJs(
                JSONObject()
                    .put("kind", "migrationCopyDone")
                    .put("ok", false)
                    .put("cancelled", true)
                    .toString()
            )
            return
        }
        postToJs(
            JSONObject()
                .put("kind", "migrationProgress")
                .put("phase", "copy")
                .put("message", "正在复制旧数据…")
                .toString()
        )
        Thread {
            try {
                val stats = MigrationCopyStats()
                copyMigrationTree(treeUri, stats)
                postToJs(
                    JSONObject()
                        .put("kind", "migrationCopyDone")
                        .put("ok", true)
                        .put("copiedFiles", stats.files)
                        .put("copiedBytes", stats.bytes)
                        .put("skippedFiles", stats.skipped)
                        .put("conflicts", stats.conflicts)
                        .put("failedFiles", stats.failed)
                        .toString()
                )
            } catch (t: Throwable) {
                Log.e(TAG, "migration copy failed", t)
                postToJs(
                    JSONObject()
                        .put("kind", "migrationCopyDone")
                        .put("ok", false)
                        .put("message", "迁移复制失败：${t.message}")
                        .toString()
                )
            }
        }.start()
    }

    private fun copyMigrationTree(treeUri: Uri, stats: MigrationCopyStats) {
        val root = downloadDir?.canonicalFile
            ?: throw IllegalStateException("当前下载目录不可用")
        val rootDocId = DocumentsContract.getTreeDocumentId(treeUri)
        val rootName = queryMigrationDocumentName(treeUri, rootDocId)
        var sourceDocId = rootDocId
        if (!rootName.equals("JMComic", ignoreCase = true)) {
            val jmChild = queryMigrationChildren(treeUri, rootDocId).firstOrNull {
                it.mime == DocumentsContract.Document.MIME_TYPE_DIR &&
                    it.name.equals("JMComic", ignoreCase = true)
            } ?: throw IllegalArgumentException(
                "请选择旧版 JMComic 目录，或包含 JMComic 的上级目录"
            )
            sourceDocId = jmChild.id
        }
        var lastProgressAt = 0L
        val reportProgress: (String) -> Unit = { name ->
            val now = System.currentTimeMillis()
            if (stats.files == 1 || now - lastProgressAt >= 750) {
                lastProgressAt = now
                postToJs(
                    JSONObject()
                        .put("kind", "migrationProgress")
                        .put("phase", "copy")
                        .put("files", stats.files)
                        .put("bytes", stats.bytes)
                        .put("message", "已复制 ${stats.files} 个文件 · ${formatBytes(stats.bytes)}")
                        .put("name", name)
                        .toString()
                )
            }
        }
        copyMigrationChildren(
            treeUri, sourceDocId, root, root, stats, reportProgress, 0
        )
    }

    private fun copyMigrationChildren(
        treeUri: Uri,
        parentDocumentId: String,
        destDir: File,
        destRoot: File,
        stats: MigrationCopyStats,
        reportProgress: (String) -> Unit,
        depth: Int
    ) {
        if (depth > MAX_MIGRATION_DEPTH) {
            throw MigrationLimitException("目录嵌套超过 $MAX_MIGRATION_DEPTH 层，已停止迁移")
        }
        val canonicalDest = destDir.canonicalFile
        if (canonicalDest != destRoot &&
            !canonicalDest.path.startsWith(destRoot.path + File.separator)
        ) {
            return
        }
        if (!destDir.exists() && !destDir.mkdirs()) {
            throw IllegalStateException("无法创建目录：${destDir.absolutePath}")
        }
        for (doc in queryMigrationChildren(treeUri, parentDocumentId)) {
            val processed = stats.files + stats.directories + stats.skipped +
                stats.conflicts + stats.failed
            if (processed >= MAX_MIGRATION_FILES) {
                throw MigrationLimitException(
                    "文件数量超过 $MAX_MIGRATION_FILES 个，已停止迁移"
                )
            }
            val name = safeMigrationName(doc.name)
            val dest = File(destDir, name)
            if (doc.mime == DocumentsContract.Document.MIME_TYPE_DIR) {
                stats.directories++
                if (dest.exists() && !dest.isDirectory) {
                    stats.conflicts++
                    stats.skipped++
                    continue
                }
                copyMigrationChildren(
                    treeUri, doc.id, dest, destRoot, stats, reportProgress,
                    depth + 1
                )
                continue
            }

            val ext = doc.name.substringAfterLast('.', "").lowercase()
            if (ext.isEmpty() || ".$ext" !in MIGRATION_FILE_EXTS) {
                stats.skipped++
                continue
            }
            if (dest.exists()) {
                if (dest.isFile && doc.size >= 0L && dest.length() == doc.size) {
                    stats.skipped++
                    continue
                }
                if (!dest.isFile || dest.length() > 0L) {
                    stats.conflicts++
                    stats.skipped++
                    continue
                }
            }
            val available = destRoot.usableSpace
            if (doc.size >= 0L &&
                doc.size > available - MIGRATION_FREE_SPACE_MARGIN
            ) {
                throw MigrationLimitException(
                    "可用空间不足，无法复制 ${doc.name}（需要 ${formatBytes(doc.size)}）"
                )
            }
            if (stats.bytes + maxOf(doc.size, 0L) > MAX_MIGRATION_BYTES) {
                throw MigrationLimitException(
                    "迁移总量超过 ${formatBytes(MAX_MIGRATION_BYTES)}，已停止迁移"
                )
            }

            val tmp = File(
                destDir,
                ".jm-migrate-${Integer.toHexString(dest.name.hashCode())}.tmp"
            )
            try {
                val sourceUri = DocumentsContract.buildDocumentUriUsingTree(
                    treeUri, doc.id
                )
                val input = contentResolver.openInputStream(sourceUri)
                    ?: throw IllegalStateException("无法读取文件")
                var copied = 0L
                BufferedInputStream(input).use { src ->
                    BufferedOutputStream(FileOutputStream(tmp)).use { out ->
                        val buffer = ByteArray(64 * 1024)
                        while (true) {
                            val n = src.read(buffer)
                            if (n <= 0) break
                            out.write(buffer, 0, n)
                            copied += n
                            if (stats.bytes + copied > MAX_MIGRATION_BYTES) {
                                throw MigrationLimitException(
                                    "迁移总量超过 ${formatBytes(MAX_MIGRATION_BYTES)}，已停止迁移"
                                )
                            }
                        }
                    }
                }
                if (dest.exists() && !dest.delete()) {
                    throw IllegalStateException("无法替换空目标文件")
                }
                if (!tmp.renameTo(dest)) {
                    tmp.copyTo(dest, overwrite = true)
                    tmp.delete()
                }
                stats.files++
                stats.bytes += copied
                reportProgress(name)
            } catch (t: MigrationLimitException) {
                throw t
            } catch (t: Throwable) {
                stats.failed++
                Log.w(TAG, "migration copy skipped: ${doc.name}", t)
            } finally {
                if (tmp.exists()) {
                    tmp.delete()
                }
            }
        }
    }

    private fun queryMigrationDocumentName(
        treeUri: Uri,
        documentId: String
    ): String? {
        val documentUri = DocumentsContract.buildDocumentUriUsingTree(
            treeUri, documentId
        )
        return contentResolver.query(
            documentUri,
            arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME),
            null, null, null
        )?.use { cursor ->
            if (cursor.moveToFirst()) cursor.getString(0) else null
        }
    }

    private fun queryMigrationChildren(
        treeUri: Uri,
        parentDocumentId: String
    ): List<MigrationDoc> {
        val projection = arrayOf(
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE
        )
        val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(
            treeUri, parentDocumentId
        )
        val result = ArrayList<MigrationDoc>()
        contentResolver.query(
            childrenUri, projection, null, null, null
        )?.use { cursor ->
            val idCol = cursor.getColumnIndexOrThrow(
                DocumentsContract.Document.COLUMN_DOCUMENT_ID
            )
            val nameCol = cursor.getColumnIndexOrThrow(
                DocumentsContract.Document.COLUMN_DISPLAY_NAME
            )
            val mimeCol = cursor.getColumnIndexOrThrow(
                DocumentsContract.Document.COLUMN_MIME_TYPE
            )
            val sizeCol = cursor.getColumnIndexOrThrow(
                DocumentsContract.Document.COLUMN_SIZE
            )
            while (cursor.moveToNext()) {
                val id = cursor.getString(idCol) ?: continue
                val name = cursor.getString(nameCol) ?: continue
                val mime = cursor.getString(mimeCol) ?: "application/octet-stream"
                val size = if (cursor.isNull(sizeCol)) -1L
                else cursor.getLong(sizeCol)
                result.add(MigrationDoc(id, name, mime, size))
            }
        }
        return result
    }

    private fun safeMigrationName(raw: String): String {
        var name = raw.replace('/', '_').replace('\u0000', '_').trim()
        if (name.isEmpty() || name == "." || name == "..") {
            name = "unnamed"
        }
        val encoded = name.toByteArray(Charsets.UTF_8)
        if (encoded.size <= 220) return name
        val dot = name.lastIndexOf('.')
        val ext = if (dot > 0 && name.length - dot <= 10) name.substring(dot) else ""
        val stem = if (ext.isEmpty()) name else name.substring(0, dot)
        val suffix = "~" + MessageDigest.getInstance("SHA-256")
            .digest(raw.toByteArray(Charsets.UTF_8))
            .take(4)
            .joinToString("") { "%02x".format(it.toInt() and 0xff) }
        val budget = maxOf(
            1, 220 - suffix.toByteArray(Charsets.UTF_8).size -
                ext.toByteArray(Charsets.UTF_8).size
        )
        var cut = stem
        while (cut.isNotEmpty() &&
            cut.toByteArray(Charsets.UTF_8).size > budget
        ) {
            cut = cut.dropLast(1)
        }
        return (cut.ifEmpty { "file" }) + suffix + ext
    }

    private fun formatBytes(value: Long): String {
        val safe = value.coerceAtLeast(0L)
        if (safe >= 1024L * 1024L * 1024L) {
            return String.format("%.2f GB", safe / 1024.0 / 1024.0 / 1024.0)
        }
        if (safe >= 1024L * 1024L) {
            return String.format("%.1f MB", safe / 1024.0 / 1024.0)
        }
        if (safe >= 1024L) {
            return String.format("%.1f KB", safe / 1024.0)
        }
        return "$safe B"
    }

    /**
     * Python 事件统一入口：
     *   1. 根据下载状态启动 / 更新 / 停止前台服务（保活 + 通知栏进度）
     *   2. 原样转发给 JS
     */
    private fun onPythonEvent(json: String) {
        var evKind = ""
        try {
            val ev = JSONObject(json)
            evKind = ev.optString("kind")
            when (evKind) {
                "downloadStarted" -> {
                    notifRunning = true
                    lastNotifAt = 0L
                    ensureNotificationPermission()
                    DownloadService.start(this, "正在准备下载…")
                }
                "imgProgress" -> {
                    if (notifRunning) {
                        val now = System.currentTimeMillis()
                        // 图片进度可能每秒十几次，通知栏 1 秒更新一次就够了
                        if (now - lastNotifAt >= 1000) {
                            lastNotifAt = now
                            val done = ev.optInt("done", 0)
                            val total = ev.optInt("total", 0)
                            val aid = ev.optString("albumId", "")
                            val text = if (total > 0) {
                                "本子 $aid：$done / $total 张"
                            } else {
                                "本子 $aid：已下载 $done 张"
                            }
                            DownloadService.update(this, text)
                        }
                    }
                }
                "progress" -> {
                    if (notifRunning) {
                        val i = ev.optInt("index", 0)
                        val n = ev.optInt("total", 0)
                        DownloadService.update(this, "批量下载 $i / $n")
                    }
                }
                "downloadCancelling" -> {
                    if (notifRunning) DownloadService.update(this, "正在取消下载…")
                }
                "downloadDone" -> {
                    notifRunning = false
                    DownloadService.stop(this)
                }
                "downloadDirChanged" -> {
                    val path = ev.optString("path", "").trim()
                    var changedDir: File? = null
                    if (path.isNotEmpty()) {
                        try {
                            val changed = File(path).canonicalFile
                            if (changed.isDirectory) {
                                downloadDir = changed
                                changedDir = changed
                                getSharedPreferences(
                                    PREFS_SETTINGS, MODE_PRIVATE
                                ).edit()
                                    .putString(
                                        PREF_DOWNLOAD_DIR,
                                        changed.absolutePath
                                    )
                                    .apply()
                            }
                        } catch (ignore: Throwable) {
                            // Python 已返回明确结果；路径异常时保留旧目录。
                        }
                    }
                    val shouldOpen = openAfterRelocate
                    openAfterRelocate = false
                    changedDir?.let { target ->
                        if (!shouldOpen) return@let
                        main.post {
                            if (!openFolderWithSystem(target)) {
                                Toast.makeText(
                                    this,
                                    "系统文件管理器无法打开该目录",
                                    Toast.LENGTH_SHORT
                                ).show()
                            }
                        }
                    }
                }
                "openFile" -> {
                    // 其他格式仍交给系统应用
                    openWithSystem(ev.optString("path"))
                }
                "renderPdf" -> {
                    // 书架 PDF：原生渲染成逐页 PNG，再回推给 WebView 画廊。
                    // id/progress 必须原样带回：PDF 的阅读进度按本子 ID 存储，
                    // 用文件名当 ID 会查不到进度，表现为每次打开都从第 1 页开始。
                    renderPdfToImages(
                        ev.optString("path"),
                        ev.optString("title"),
                        ev.optString("id"),
                        ev.optJSONObject("progress"),
                        ev.optInt("seq", 0)
                    )
                }
            }
        } catch (ignore: Throwable) {
            // 事件格式异常不能影响 JS 收到原始消息
        }
        postToJs(json)
        if (evKind == "ready" && downloadDirWarning.isNotEmpty()) {
            postToJs(
                JSONObject()
                    .put("kind", "downloadDirWarning")
                    .put("message", downloadDirWarning)
                    .toString()
            )
        }
    }

    /**
     * 读取下载目录内的文件并作为 WebResourceResponse 返回给 WebView。
     * 仅允许 downloadDir 内的普通文件（canonical path 校验，防目录穿越）。
     */
    private fun serveLocalFile(rawPath: String): WebResourceResponse? {
        return try {
            val root = downloadDir ?: return null
            val rel = Uri.decode(rawPath).trimStart('/')
            if (rel.isEmpty()) return null
            val file = File(root, rel).canonicalFile
            if (!file.path.startsWith(root.path + File.separator) || !file.isFile) {
                return null
            }
            val ext = file.extension.lowercase()
            val mime = android.webkit.MimeTypeMap.getSingleton()
                .getMimeTypeFromExtension(ext) ?: "application/octet-stream"
            WebResourceResponse(mime, null, FileInputStream(file))
        } catch (t: Throwable) {
            null
        }
    }

    /** 用系统默认应用打开下载目录内的文件（PDF/ZIP 等）。 */
    private fun openWithSystem(relPath: String) {
        if (relPath.isNullOrEmpty()) return
        val root = downloadDir ?: return
        val file = try {
            File(root, relPath).canonicalFile
        } catch (t: Throwable) {
            return
        }
        if (!file.path.startsWith(root.path + File.separator) || !file.isFile) return

        val uri = try {
            FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
        } catch (t: Throwable) {
            return
        }
        val ext = file.extension.lowercase()
        val mime = android.webkit.MimeTypeMap.getSingleton()
            .getMimeTypeFromExtension(ext) ?: "application/octet-stream"
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, mime)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        main.post {
            try {
                startActivity(intent)
            } catch (t: Throwable) {
                Toast.makeText(this, "没有可打开该文件的应用", Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun ensureNotificationPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            // Python 回调来自工作线程，requestPermissions 必须回主线程调用
            main.post {
                try {
                    requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1001)
                } catch (ignore: Throwable) {
                    // 拒绝也不影响前台服务运行，只是通知不可见
                }
            }
        }
    }

    private fun postToJs(json: String) {
        main.post {
            if (!pageReady) {
                // WebView 还没加载完页面：先缓存，onPageFinished 时统一补发
                pendingJs.addLast(json)
                if (pendingJs.size > 500) {
                    pendingJs.removeFirst()   // 极端情况下防止无限堆积
                }
                return@post
            }
            sendToJs(json)
        }
    }

    private fun sendToJs(json: String) {
        try {
            webView.evaluateJavascript(
                "window.jmOnEvent(" + JSONObject.quote(json) + ");", null
            )
        } catch (ignore: Throwable) {
            // WebView 可能已销毁
        }
    }

    private fun flushPendingJs() {
        pageReady = true
        while (pendingJs.isNotEmpty()) {
            sendToJs(pendingJs.removeFirst())
        }
    }

    private fun beginPdfRender(requestSeq: Int): Long {
        synchronized(pdfRenderLock) {
            if (requestSeq > 0 && cancelledLibraryRenderSeqs.remove(requestSeq)) {
                return -1L
            }
            pdfRenderGeneration += 1L
            return pdfRenderGeneration
        }
    }

    private fun cancelPdfRender(requestSeq: Int) {
        synchronized(pdfRenderLock) {
            if (requestSeq > 0) {
                cancelledLibraryRenderSeqs.add(requestSeq)
                while (cancelledLibraryRenderSeqs.size > 64) {
                    val oldest = cancelledLibraryRenderSeqs.minOrNull() ?: break
                    cancelledLibraryRenderSeqs.remove(oldest)
                }
            }
            pdfRenderGeneration += 1L
        }
    }

    private fun isPdfRenderCurrent(generation: Long): Boolean {
        synchronized(pdfRenderLock) {
            return pdfRenderGeneration == generation
        }
    }

    /**
     * 书架 PDF 内置阅读：用 Android PdfRenderer 把每页渲染成 PNG 放到
     * 下载目录 .pdfcache/，再通过 libraryImages 事件交给 WebView 画廊。
     * 每次打开有独立 generation；取消后当前页结束即停止并用临时目录隔离半成品。
     */
    private fun renderPdfToImages(
        relPath: String,
        title: String,
        albumId: String = "",
        progress: JSONObject? = null,
        requestSeq: Int = 0
    ) {
        if (relPath.isNullOrEmpty()) return
        val root = downloadDir ?: return
        val file = try {
            File(root, relPath).canonicalFile
        } catch (t: Throwable) {
            return
        }
        if (!file.path.startsWith(root.path + File.separator) || !file.isFile) return

        val generation = beginPdfRender(requestSeq)
        if (generation < 0L) return
        val stableId = if (albumId.isNotEmpty()) albumId else file.nameWithoutExtension

        Thread {
            var workDir: File? = null
            try {
                val tag = Integer.toHexString(
                    (file.absolutePath + "|" + file.lastModified()).hashCode()
                )
                val cacheRoot = File(root, ".pdfcache")
                val outDir = File(
                    cacheRoot,
                    file.nameWithoutExtension.take(20) + "_" + tag
                )

                fun entry(f: File): JSONObject {
                    val rel = f.relativeTo(root).path
                        .replace(File.separatorChar, '/')
                    return JSONObject()
                        .put("url", Uri.encode(rel, "/"))
                        .put("name", f.name)
                }

                val pfd = ParcelFileDescriptor.open(
                    file, ParcelFileDescriptor.MODE_READ_ONLY
                )
                val renderer = PdfRenderer(pfd)
                val images = JSONArray()
                try {
                    val pageCount = renderer.pageCount
                    val cached = (1..pageCount).map {
                        File(outDir, "page-%04d.png".format(it))
                    }
                    if (pageCount > 0 && cached.all { it.isFile }) {
                        cached.forEach { images.put(entry(it)) }
                    } else {
                        // 半成品不直接写最终目录；取消时只清理本次 staging。
                        outDir.deleteRecursively()
                        cacheRoot.mkdirs()
                        val staging = File(
                            cacheRoot,
                            ".render-${tag}-${generation}"
                        )
                        staging.deleteRecursively()
                        staging.mkdirs()
                        workDir = staging

                        val scale = 1.5f
                        var cancelled = false
                        for (i in 0 until pageCount) {
                            if (!isPdfRenderCurrent(generation)) {
                                cancelled = true
                                break
                            }
                            val page = renderer.openPage(i)
                            val w = maxOf(1, (page.width * scale).toInt())
                            val h = maxOf(1, (page.height * scale).toInt())
                            val bmp = Bitmap.createBitmap(
                                w, h, Bitmap.Config.ARGB_8888
                            )
                            try {
                                bmp.eraseColor(Color.WHITE)
                                page.render(
                                    bmp,
                                    null,
                                    null,
                                    PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY
                                )
                                if (!isPdfRenderCurrent(generation)) {
                                    cancelled = true
                                } else {
                                    val out = File(
                                        staging,
                                        "page-%04d.png".format(i + 1)
                                    )
                                    FileOutputStream(out).use {
                                        bmp.compress(
                                            Bitmap.CompressFormat.PNG, 100, it
                                        )
                                    }
                                }
                            } finally {
                                page.close()
                                bmp.recycle()
                            }
                            if (cancelled ||
                                !isPdfRenderCurrent(generation)) {
                                cancelled = true
                                break
                            }
                            if (i % 2 == 0 || i == pageCount - 1) {
                                postToJs(
                                    JSONObject()
                                        .put("kind", "pdfProgress")
                                        .put("id", stableId)
                                        .put("seq", requestSeq)
                                        .put("page", i + 1)
                                        .put("total", pageCount)
                                        .toString()
                                )
                            }
                        }
                        if (cancelled ||
                            !isPdfRenderCurrent(generation)) {
                            return@Thread
                        }

                        outDir.deleteRecursively()
                        if (!staging.renameTo(outDir)) {
                            outDir.mkdirs()
                            staging.listFiles()?.forEach { src ->
                                src.copyTo(
                                    File(outDir, src.name), overwrite = true
                                )
                                src.delete()
                            }
                            staging.deleteRecursively()
                        }
                        workDir = null
                        cached.forEach { images.put(entry(it)) }
                    }
                } finally {
                    renderer.close()
                    pfd.close()
                }

                if (!isPdfRenderCurrent(generation)) return@Thread
                val payload = JSONObject()
                    .put("kind", "libraryImages")
                    .put("id", stableId)
                    .put("seq", requestSeq)
                    .put("title", title)
                    .put("display", "scroll")
                    .put("images", images)
                if (progress != null) {
                    payload.put("progress", progress)
                }
                postToJs(payload.toString())
            } catch (t: Throwable) {
                if (!isPdfRenderCurrent(generation)) return@Thread
                Log.e(TAG, "renderPdf failed", t)
                main.post {
                    Toast.makeText(
                        this@MainActivity,
                        "PDF 渲染失败：${t.message}",
                        Toast.LENGTH_LONG
                    ).show()
                }
                try {
                    postToJs(
                        JSONObject()
                            .put("kind", "error")
                            .put("message", "PDF 渲染失败：${t.message}")
                            .put("seq", requestSeq)
                            .toString()
                    )
                } catch (ignore: Throwable) {
                }
            } finally {
                try {
                    workDir?.deleteRecursively()
                } catch (_ignored: Throwable) {
                }
            }
        }.start()
    }

    /**
     * 系统返回键：先让 Web UI 处理（关阅读器/弹窗、详情返回来源页、
     * 其他标签回下载页），只有 UI 返回 false 时才退出 Activity。
     * 旧版没有拦截，按返回会直接从详情页退出整个 App。
     */
    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (!::webView.isInitialized) {
            finish()
            return
        }
        try {
            webView.evaluateJavascript(
                "(function(){try{return (window.jmHandleBack && window.jmHandleBack())?'1':'0';}catch(e){return '0';}})()"
            ) { result ->
                val handled = result == "\"1\"" || result == "1"
                if (!handled) {
                    finish()
                }
            }
        } catch (t: Throwable) {
            finish()
        }
    }

    override fun onDestroy() {
        try {
            bridge?.callAttr("shutdown")
        } catch (ignore: Throwable) {
        }
        try {
            DownloadService.stop(this)
        } catch (ignore: Throwable) {
        }
        super.onDestroy()
    }
}
