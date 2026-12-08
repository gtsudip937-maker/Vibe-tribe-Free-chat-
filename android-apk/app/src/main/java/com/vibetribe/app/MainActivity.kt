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
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.view.View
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
    private var fileUploadCallback: ValueCallback<Array<Uri>>? = null
    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var lastBackPressedMs = 0L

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
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { grants ->
            val webReq = pendingWebPermissionRequest
            pendingWebPermissionRequest = null
            if (webReq != null) {
                val allGranted = grants.values.any { it }
                if (allGranted) {
                    webReq.grant(webReq.resources)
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
                    visibility = View.GONE
                    webView.visibility = View.VISIBLE
                    webView.reload()
                }
            }
            addView(title)
            addView(msg)
            addView(retryBtn)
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
            userAgentString = "$userAgentString VibeTribeAPK/1.0"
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
                super.onPageFinished(view, url)
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                swipeRefresh.isRefreshing = false
                if (request?.isForMainFrame == true) {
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

        webView.loadUrl(resolveLaunchUrl(intent))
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
            webView.loadUrl(deepLinkUrl)
        }
    }
}
