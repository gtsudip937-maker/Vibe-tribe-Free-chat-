package com.vibetribe.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.DownloadManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.view.View
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var swipeRefresh: SwipeRefreshLayout
    private lateinit var offlinePanel: LinearLayout
    private lateinit var startupOverlay: LinearLayout
    private lateinit var startupStatusText: TextView
    private var fileUploadCallback: ValueCallback<Array<Uri>>? = null
    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var lastBackPressedMs = 0L
    @Volatile
    private var isDestroyedFlag = false
    @Volatile
    private var isCallActive = false

    companion object {
        private const val CHANNEL_CALLS = "vibetribe_calls"
        private const val CHANNEL_MESSAGES = "vibetribe_messages"
        private const val CHANNEL_SOCIAL = "vibetribe_social"
        private const val EXTRA_DEEP_LINK = "vibe_deep_link"
    }

    private inner class VibeTribeAndroidBridge {
        @JavascriptInterface
        fun showNotification(
            id: String?,
            title: String?,
            body: String?,
            category: String?,
            deepLink: String?
        ) {
            runOnUiThread {
                postNativeNotification(
                    id = id ?: "vt_${System.currentTimeMillis()}",
                    title = title ?: "VIBE TRIBE",
                    body = body ?: "",
                    category = category ?: "social",
                    deepLink = deepLink ?: "/"
                )
            }
        }

        @JavascriptInterface
        fun getApkVersionCode(): Int = BuildConfig.VERSION_CODE

        @JavascriptInterface
        fun getApkVersionName(): String = BuildConfig.VERSION_NAME

        @JavascriptInterface
        fun clearWebViewCache() {
            runOnUiThread {
                try {
                    if (::webView.isInitialized) {
                        webView.clearCache(true)
                    }
                } catch (_: Exception) {
                    // Ignore WebView cache cleanup race
                }
            }
        }

        @JavascriptInterface
        fun setCallActive(active: Boolean, isVideo: Boolean) {
            runOnUiThread {
                updateNativeCallState(active, isVideo)
            }
        }
    }

    private fun updateNativeCallState(active: Boolean, isVideo: Boolean) {
        isCallActive = active
        try {
            val audioManager = getSystemService(AUDIO_SERVICE) as AudioManager
            audioManager.mode = if (active) {
                AudioManager.MODE_IN_COMMUNICATION
            } else {
                AudioManager.MODE_NORMAL
            }
        } catch (_: Exception) {
            // Ignore audio routing restriction
        }

        if (active && isVideo) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }

        try {
            val serviceIntent = Intent(this, CallKeepAliveService::class.java).apply {
                action = if (active) CallKeepAliveService.ACTION_START else CallKeepAliveService.ACTION_STOP
                putExtra(CallKeepAliveService.EXTRA_IS_VIDEO, isVideo)
            }
            if (active) {
                ContextCompat.startForegroundService(this, serviceIntent)
            } else {
                startService(serviceIntent)
            }
        } catch (_: Exception) {
            // Ignore service start/stop race if backgrounded
        }
    }

    private val fileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = fileUploadCallback
            fileUploadCallback = null
            if (callback == null) return@registerForActivityResult

            if (result.resultCode == RESULT_OK) {
                val data = result.data
                val clipData = data?.clipData
                val uris = when {
                    clipData != null && clipData.itemCount > 0 -> {
                        Array(clipData.itemCount) { i -> clipData.getItemAt(i).uri }
                    }
                    data?.data != null -> arrayOf(data.data!!)
                    else -> null
                }
                callback.onReceiveValue(uris)
            } else {
                callback.onReceiveValue(null)
            }
        }

    private val runtimePermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { _ ->
            val webReq = pendingWebPermissionRequest
            pendingWebPermissionRequest = null
            if (webReq != null) {
                val grantedResources = webReq.resources.filter { res ->
                    when (res) {
                        PermissionRequest.RESOURCE_VIDEO_CAPTURE ->
                            ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
                        PermissionRequest.RESOURCE_AUDIO_CAPTURE ->
                            ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                        else -> true
                    }
                }.toTypedArray()

                if (grantedResources.isNotEmpty()) {
                    webReq.grant(grantedResources)
                } else {
                    webReq.deny()
                }
            }
        }

    private fun createNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(NOTIFICATION_SERVICE) as NotificationManager

        val ringtoneSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
        val ringtoneAttrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()

        val callsChannel = NotificationChannel(
            CHANNEL_CALLS,
            "Voice & Video Calls",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Incoming voice and video calls on VIBE TRIBE"
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 450, 200, 450, 200, 450)
            setSound(ringtoneSound, ringtoneAttrs)
        }

        val messagesChannel = NotificationChannel(
            CHANNEL_MESSAGES,
            "Direct & Group Messages",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Real-time chat messages on VIBE TRIBE"
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 200, 100, 200)
        }

        val socialChannel = NotificationChannel(
            CHANNEL_SOCIAL,
            "Likes, Follows & Comments",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Followers, post/reel likes, comments, and mentions"
            enableVibration(true)
        }

        manager.createNotificationChannel(callsChannel)
        manager.createNotificationChannel(messagesChannel)
        manager.createNotificationChannel(socialChannel)
    }

    private fun postNativeNotification(
        id: String,
        title: String,
        body: String,
        category: String,
        deepLink: String
    ) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                return
            }
        }

        val normalizedCategory = category.lowercase()
        val channelId = when (normalizedCategory) {
            "call" -> CHANNEL_CALLS
            "message" -> CHANNEL_MESSAGES
            else -> CHANNEL_SOCIAL
        }

        val tapIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(EXTRA_DEEP_LINK, deepLink)
        }
        val notifNumericId = id.hashCode()
        val pendingIntent = PendingIntent.getActivity(
            this,
            notifNumericId,
            tapIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = NotificationCompat.Builder(this, channelId)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)

        if (normalizedCategory == "call") {
            builder.setCategory(NotificationCompat.CATEGORY_CALL)
            builder.setVibrate(longArrayOf(0, 450, 200, 450, 200, 450))
        } else {
            builder.setCategory(
                if (normalizedCategory == "message") NotificationCompat.CATEGORY_MESSAGE
                else NotificationCompat.CATEGORY_SOCIAL
            )
        }

        try {
            NotificationManagerCompat.from(this).notify(notifNumericId, builder.build())
        } catch (_: SecurityException) {
            // Permission denied by user
        }
    }

    private fun resolveLaunchUrl(intent: Intent?): String {
        val baseUrl = BuildConfig.VIBE_TRIBE_URL
        val deepLink = intent?.getStringExtra(EXTRA_DEEP_LINK)?.trim() ?: ""
        if (deepLink.isEmpty() || deepLink == "/") return baseUrl
        return try {
            val baseUri = Uri.parse(baseUrl)
            val origin = "${baseUri.scheme}://${baseUri.authority}"
            if (deepLink.startsWith("/")) "$origin$deepLink" else baseUrl
        } catch (_: Exception) {
            baseUrl
        }
    }

    private fun warmUpAndLoad(targetUrl: String) {
        val origin = try {
            val uri = Uri.parse(targetUrl)
            "${uri.scheme}://${uri.authority}"
        } catch (_: Exception) {
            ""
        }

        if (origin.isEmpty()) {
            webView.loadUrl(targetUrl)
            return
        }

        runOnUiThread {
            offlinePanel.visibility = View.GONE
            startupOverlay.visibility = View.VISIBLE
            startupStatusText.text = "Connecting to VIBE TRIBE..."
        }

        Thread {
            val pingUrl = "$origin/api/ping"
            val startedAt = System.currentTimeMillis()
            var serverReady = false

            // Wait cleanly behind VIBE TRIBE branded splash while Render wakes up (max ~55s)
            while (!isDestroyedFlag && System.currentTimeMillis() - startedAt < 55_000L) {
                try {
                    val conn = (java.net.URL(pingUrl).openConnection() as java.net.HttpURLConnection).apply {
                        connectTimeout = 5_000
                        readTimeout = 5_000
                        requestMethod = "GET"
                        setRequestProperty("Cache-Control", "no-cache")
                    }
                    val code = conn.responseCode
                    val contentType = conn.contentType?.lowercase() ?: ""
                    val body = try {
                        conn.inputStream.bufferedReader().use { it.readText() }
                    } catch (_: Exception) {
                        ""
                    } finally {
                        conn.disconnect()
                    }
                    if (code == 200 && contentType.contains("application/json") && body.contains("\"ok\":true")) {
                        serverReady = true
                        break
                    }
                } catch (_: Exception) {
                    // Server waking or temporary network glitch
                }

                val elapsedSec = (System.currentTimeMillis() - startedAt) / 1000L
                if (elapsedSec >= 3L && !isDestroyedFlag) {
                    runOnUiThread {
                        startupStatusText.text = "Waking up VIBE TRIBE server (${elapsedSec}s)..."
                    }
                }
                try {
                    Thread.sleep(1_500L)
                } catch (_: InterruptedException) {
                    break
                }
            }

            if (!isDestroyedFlag) {
                runOnUiThread {
                    if (serverReady) {
                        startupStatusText.text = "Loading your feed..."
                    }
                    webView.visibility = View.VISIBLE
                    webView.loadUrl(targetUrl)
                }
            }
        }.start()
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        createNotificationChannels()

        val root = SwipeRefreshLayout(this).also {
            it.setColorSchemeColors(0xFF8B5CF6.toInt(), 0xFFEC4899.toInt())
            it.isEnabled = false
            it.setOnChildScrollUpCallback { _, _ -> true }
        }
        swipeRefresh = root

        val container = android.widget.FrameLayout(this)
        webView = WebView(this)
        offlinePanel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = android.view.Gravity.CENTER
            setPadding(64, 64, 64, 64)
            setBackgroundColor(0xFF0B0A1A.toInt())
            visibility = View.GONE

            val title = TextView(this@MainActivity).apply {
                text = "VIBE TRIBE"
                textSize = 24f
                setTextColor(0xFFFFFFFF.toInt())
                gravity = android.view.Gravity.CENTER
            }
            val msg = TextView(this@MainActivity).apply {
                text = "Unable to connect to your VIBE TRIBE server. Check internet or domain DNS and retry."
                textSize = 14f
                setTextColor(0xFFCBD5E1.toInt())
                gravity = android.view.Gravity.CENTER
                setPadding(0, 24, 0, 36)
            }
            val retryBtn = Button(this@MainActivity).apply {
                text = "Retry Connection"
                setBackgroundColor(0xFF8B5CF6.toInt())
                setTextColor(0xFFFFFFFF.toInt())
                setOnClickListener {
                    warmUpAndLoad(resolveLaunchUrl(intent))
                }
            }
            addView(title)
            addView(msg)
            addView(retryBtn)
        }

        startupOverlay = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = android.view.Gravity.CENTER
            setPadding(64, 64, 64, 64)
            setBackgroundColor(0xFF0B0A1A.toInt())
            visibility = View.VISIBLE

            val icon = android.widget.ImageView(this@MainActivity).apply {
                setImageResource(R.mipmap.ic_launcher)
                val sizePx = (92 * resources.displayMetrics.density).toInt()
                layoutParams = LinearLayout.LayoutParams(sizePx, sizePx).apply {
                    bottomMargin = (20 * resources.displayMetrics.density).toInt()
                }
            }
            val title = TextView(this@MainActivity).apply {
                text = "VIBE TRIBE"
                textSize = 26f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
                setTextColor(0xFFFFFFFF.toInt())
                gravity = android.view.Gravity.CENTER
            }
            val subtitle = TextView(this@MainActivity).apply {
                text = "Your World, Your People."
                textSize = 14f
                setTextColor(0xFFF472B6.toInt())
                gravity = android.view.Gravity.CENTER
                setPadding(0, 8, 0, 28)
            }
            val spinner = android.widget.ProgressBar(this@MainActivity).apply {
                isIndeterminate = true
            }
            startupStatusText = TextView(this@MainActivity).apply {
                text = "Connecting to VIBE TRIBE..."
                textSize = 13f
                setTextColor(0xFFC4B5FD.toInt())
                gravity = android.view.Gravity.CENTER
                setPadding(0, 20, 0, 0)
            }
            addView(icon)
            addView(title)
            addView(subtitle)
            addView(spinner)
            addView(startupStatusText)
        }

        container.addView(
            webView,
            android.widget.FrameLayout.LayoutParams(
                android.widget.FrameLayout.LayoutParams.MATCH_PARENT,
                android.widget.FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        container.addView(
            offlinePanel,
            android.widget.FrameLayout.LayoutParams(
                android.widget.FrameLayout.LayoutParams.MATCH_PARENT,
                android.widget.FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        container.addView(
            startupOverlay,
            android.widget.FrameLayout.LayoutParams(
                android.widget.FrameLayout.LayoutParams.MATCH_PARENT,
                android.widget.FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        root.addView(container)
        setContentView(root)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                runtimePermissionLauncher.launch(arrayOf(Manifest.permission.POST_NOTIFICATIONS))
            }
        }

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)

        webView.overScrollMode = View.OVER_SCROLL_NEVER
        webView.addJavascriptInterface(VibeTribeAndroidBridge(), "VibeTribeAndroid")
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            cacheMode = WebSettings.LOAD_DEFAULT
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = true
            allowContentAccess = true
            useWideViewPort = true
            loadWithOverviewMode = true
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            userAgentString = "$userAgentString VibeTribeAPK/${BuildConfig.VERSION_NAME} VibeTribeCode/${BuildConfig.VERSION_CODE}"
        }

        swipeRefresh.isRefreshing = false

        val configuredHost = try {
            Uri.parse(BuildConfig.VIBE_TRIBE_URL).host ?: ""
        } catch (_: Exception) {
            ""
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url ?: return false
                val scheme = url.scheme?.lowercase() ?: ""

                // Open UPI, Paytm, PhonePe, Google Pay, phone, email links in native Android apps
                if (scheme in setOf("upi", "paytmmp", "tez", "phonepe", "bhim", "tel", "mailto")) {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, url))
                    } catch (_: Exception) {
                        // App not installed
                    }
                    return true
                }

                val host = url.host?.lowercase() ?: ""
                val isAppOrAuthHost =
                    host == configuredHost.lowercase() ||
                    host == "www.${configuredHost.lowercase()}"

                if ((scheme == "http" || scheme == "https") && !isAppOrAuthHost && configuredHost.isNotEmpty()) {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, url))
                    } catch (_: Exception) {
                        // Ignore
                    }
                    return true
                }
                return false
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                swipeRefresh.isRefreshing = false
                view?.evaluateJavascript(
                    "(function(){ try { return document.title || ''; } catch(e){ return ''; } })()"
                ) { rawTitle ->
                    val title = rawTitle?.trim('"') ?: ""
                    if (title.contains("Application Loading", ignoreCase = true) || title.contains("Render", ignoreCase = true)) {
                        startupOverlay.visibility = View.VISIBLE
                        startupStatusText.text = "Waking up VIBE TRIBE server..."
                        view.postDelayed({
                            if (!isDestroyedFlag) {
                                warmUpAndLoad(url ?: resolveLaunchUrl(intent))
                            }
                        }, 2_500L)
                    } else {
                        startupOverlay.visibility = View.GONE
                    }
                }
                super.onPageFinished(view, url)
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                swipeRefresh.isRefreshing = false
                if (request?.isForMainFrame == true) {
                    startupOverlay.visibility = View.GONE
                    webView.visibility = View.GONE
                    offlinePanel.visibility = View.VISIBLE
                }
                super.onReceivedError(view, request, error)
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                val needed = mutableListOf<String>()
                if (request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) {
                    needed.add(Manifest.permission.CAMERA)
                }
                if (request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
                    needed.add(Manifest.permission.RECORD_AUDIO)
                }
                val missing = needed.filter {
                    ContextCompat.checkSelfPermission(this@MainActivity, it) != PackageManager.PERMISSION_GRANTED
                }
                if (missing.isEmpty()) {
                    request.grant(request.resources)
                } else {
                    pendingWebPermissionRequest = request
                    runtimePermissionLauncher.launch(missing.toTypedArray())
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                fileUploadCallback?.onReceiveValue(null)
                fileUploadCallback = filePathCallback
                val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                }
                fileChooserLauncher.launch(Intent.createChooser(intent, "Select Photo, Video, or PDF"))
                return true
            }
        }

        webView.setDownloadListener { url, userAgent, contentDisposition, mimetype, _ ->
            try {
                val request = DownloadManager.Request(Uri.parse(url)).apply {
                    setMimeType(mimetype)
                    addRequestHeader("User-Agent", userAgent)
                    setTitle(URLUtil.guessFileName(url, contentDisposition, mimetype))
                    setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    setDestinationInExternalPublicDir(
                        Environment.DIRECTORY_DOWNLOADS,
                        URLUtil.guessFileName(url, contentDisposition, mimetype)
                    )
                }
                val dm = getSystemService(DOWNLOAD_SERVICE) as DownloadManager
                dm.enqueue(request)
            } catch (_: Exception) {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                } catch (_: Exception) {
                    // Ignore
                }
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (::webView.isInitialized && webView.visibility == View.VISIBLE) {
                    webView.evaluateJavascript(
                        "(function(){ try { return !!(window.__vibeTribeHandleBack && window.__vibeTribeHandleBack()); } catch(e){ return false; } })()"
                    ) { rawResult ->
                        if (rawResult == "true") {
                            return@evaluateJavascript
                        }
                        if (webView.canGoBack()) {
                            webView.goBack()
                        } else {
                            handleDoubleBackToExit()
                        }
                    }
                } else {
                    handleDoubleBackToExit()
                }
            }
        })

        warmUpAndLoad(resolveLaunchUrl(intent))
    }

    override fun onPause() {
        super.onPause()
        if (isCallActive && ::webView.isInitialized) {
            // Keep WebView timers and WebRTC sockets alive when screen locks during an ongoing call
            webView.resumeTimers()
        }
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) {
            webView.resumeTimers()
        }
    }

    override fun onDestroy() {
        isDestroyedFlag = true
        updateNativeCallState(false, false)
        super.onDestroy()
    }

    private fun handleDoubleBackToExit() {
        val now = System.currentTimeMillis()
        if (now - lastBackPressedMs <= 2200L) {
            finish()
        } else {
            lastBackPressedMs = now
            Toast.makeText(this, "Press back again to exit VIBE TRIBE", Toast.LENGTH_SHORT).show()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val deepLinkUrl = resolveLaunchUrl(intent)
        if (deepLinkUrl != BuildConfig.VIBE_TRIBE_URL && ::webView.isInitialized) {
            warmUpAndLoad(deepLinkUrl)
        }
    }
}
