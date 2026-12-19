package com.vibetribe.app

import android.Manifest
import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.app.DownloadManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.SweepGradient
import android.graphics.drawable.GradientDrawable
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.animation.AccelerateDecelerateInterpolator
import android.view.animation.LinearInterpolator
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
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var swipeRefresh: SwipeRefreshLayout
    private lateinit var offlinePanel: LinearLayout
    private lateinit var startupOverlay: FrameLayout
    private lateinit var startupStatusText: TextView
    private var orbitRingView: VibeOrbitRingView? = null
    private var shimmerBarView: VibeShimmerBarView? = null
    private var fileUploadCallback: ValueCallback<Array<Uri>>? = null
    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var pendingInstallApkFile: File? = null
    private var pendingInstallTargetUrl: String? = null
    private var lastBackPressedMs = 0L
    @Volatile
    private var isDestroyedFlag = false
    @Volatile
    private var isCallActive = false
    @Volatile
    private var apkDownloadInProgress = false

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
                    CookieManager.getInstance().flush()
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

        @JavascriptInterface
        fun downloadAndInstallApk(rawUrl: String?, _fileName: String? = null) {
            startInAppApkDownloadAndInstall(rawUrl)
        }

        @JavascriptInterface
        fun canRequestPackageInstalls(): Boolean {
            return Build.VERSION.SDK_INT < Build.VERSION_CODES.O || packageManager.canRequestPackageInstalls()
        }

        @JavascriptInterface
        fun getPackageName(): String = BuildConfig.APPLICATION_ID
    }

    private fun emitApkInstallProgress(status: String, progress: Int, message: String) {
        if (isDestroyedFlag) return
        runOnUiThread {
            if (!::webView.isInitialized) return@runOnUiThread
            val js = "window.__vtApkInstallProgress && window.__vtApkInstallProgress(${JSONObject.quote(status)}, $progress, ${JSONObject.quote(message)});"
            try {
                webView.evaluateJavascript(js, null)
            } catch (_: Exception) {
                // Ignore WebView JS eval race
            }
        }
    }

    private fun resolveApkDownloadUrl(rawUrl: String?): String {
        val trimmed = (rawUrl ?: "").trim()
        val baseUrl = BuildConfig.VIBE_TRIBE_URL
        val origin = try {
            val baseUri = Uri.parse(baseUrl)
            "${baseUri.scheme}://${baseUri.authority}"
        } catch (_: Exception) {
            ""
        }
        if (trimmed.isEmpty()) {
            return if (origin.isNotEmpty()) "$origin/download-apk" else baseUrl
        }
        if (trimmed.startsWith("/")) {
            return if (origin.isNotEmpty()) "$origin$trimmed" else trimmed
        }
        return trimmed
    }

    private fun extractGoogleDriveConfirmUrl(html: String, baseUrl: String): String? {
        return try {
            val formActionMatch = Regex("""<form[^>]+action=["']([^"']+)["']""", RegexOption.IGNORE_CASE).find(html)
            val actionRaw = formActionMatch?.groupValues?.get(1)?.replace("&amp;", "&")
            if (!actionRaw.isNullOrBlank()) {
                val baseUri = Uri.parse(URL(URL(baseUrl), actionRaw).toString()).buildUpon()
                val inputRegex = Regex("""<input[^>]+type=["']hidden["'][^>]*>""", RegexOption.IGNORE_CASE)
                val nameRegex = Regex("""name=["']([^"']+)["']""", RegexOption.IGNORE_CASE)
                val valueRegex = Regex("""value=["']([^"']*)["']""", RegexOption.IGNORE_CASE)
                inputRegex.findAll(html).forEach { tag ->
                    val name = nameRegex.find(tag.value)?.groupValues?.get(1)
                    val value = valueRegex.find(tag.value)?.groupValues?.get(1) ?: ""
                    if (!name.isNullOrBlank()) {
                        baseUri.appendQueryParameter(name, value)
                    }
                }
                return baseUri.build().toString()
            }
            val hrefMatch = Regex("""href=["']([^"']*confirm=[^"']+)["']""", RegexOption.IGNORE_CASE).find(html)
            val hrefRaw = hrefMatch?.groupValues?.get(1)?.replace("&amp;", "&")
            if (!hrefRaw.isNullOrBlank()) {
                URL(URL(baseUrl), hrefRaw).toString()
            } else {
                null
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun startInAppApkDownloadAndInstall(rawUrl: String?) {
        if (apkDownloadInProgress) return
        val resolvedUrl = resolveApkDownloadUrl(rawUrl)
        if (!resolvedUrl.startsWith("http://") && !resolvedUrl.startsWith("https://")) {
            emitApkInstallProgress("error", 0, "Invalid update download URL.")
            return
        }

        val existingPending = pendingInstallApkFile
        if (existingPending != null && existingPending.exists() && existingPending.length() >= 50_000L && pendingInstallTargetUrl == resolvedUrl) {
            emitApkInstallProgress("installing", 100, "Opening Android installer...")
            runOnUiThread {
                installDownloadedApk(existingPending)
            }
            return
        }

        apkDownloadInProgress = true
        pendingInstallTargetUrl = resolvedUrl
        emitApkInstallProgress("downloading", 1, "Connecting to update server...")

        Thread {
            var tempFile: File? = null
            try {
                var currentUrl = resolvedUrl
                var conn: HttpURLConnection? = null
                var redirects = 0

                while (redirects < 10) {
                    val urlObj = URL(currentUrl)
                    conn = (urlObj.openConnection() as HttpURLConnection).apply {
                        instanceFollowRedirects = false
                        connectTimeout = 20_000
                        readTimeout = 45_000
                        requestMethod = "GET"
                        setRequestProperty(
                            "User-Agent",
                            "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36"
                        )
                        setRequestProperty("Accept", "application/vnd.android.package-archive,application/octet-stream,*/*")
                        val cookie = try {
                            CookieManager.getInstance().getCookie(currentUrl)
                        } catch (_: Exception) {
                            null
                        }
                        if (!cookie.isNullOrBlank()) {
                            setRequestProperty("Cookie", cookie)
                        }
                    }

                    val status = conn.responseCode
                    if (status in setOf(301, 302, 303, 307, 308)) {
                        val location = conn.getHeaderField("Location")
                        conn.disconnect()
                        if (location.isNullOrBlank()) {
                            throw IllegalStateException("Redirect target missing")
                        }
                        currentUrl = URL(urlObj, location).toString()
                        redirects++
                        continue
                    }

                    val contentType = (conn.contentType ?: "").lowercase()
                    if (status in 200..299 && contentType.contains("text/html")) {
                        val html = try {
                            conn.inputStream.bufferedReader().use { it.readText().take(64_000) }
                        } catch (_: Exception) {
                            ""
                        } finally {
                            conn.disconnect()
                        }
                        val nextDriveUrl = extractGoogleDriveConfirmUrl(html, currentUrl)
                        if (!nextDriveUrl.isNullOrBlank() && nextDriveUrl != currentUrl) {
                            currentUrl = nextDriveUrl
                            redirects++
                            continue
                        }
                        throw IllegalStateException("Update file returned HTML instead of APK")
                    }
                    break
                }

                if (conn == null || conn.responseCode !in 200..299) {
                    val code = conn?.responseCode ?: 0
                    conn?.disconnect()
                    throw IllegalStateException("Server returned HTTP $code")
                }

                val totalBytes = conn.contentLengthLong
                val updatesDir = File(cacheDir, "updates").apply { mkdirs() }
                tempFile = File(updatesDir, "VIBE-TRIBE-update.apk.part")
                val finalFile = File(updatesDir, "VIBE-TRIBE-update.apk")

                conn.inputStream.use { input ->
                    FileOutputStream(tempFile).use { output ->
                        val buffer = ByteArray(16 * 1024)
                        var downloaded = 0L
                        var lastPct = -1
                        var lastEmitAt = 0L
                        while (!isDestroyedFlag) {
                            val read = input.read(buffer)
                            if (read == -1) break
                            output.write(buffer, 0, read)
                            downloaded += read

                            val pct = if (totalBytes > 0) {
                                ((downloaded * 98L) / totalBytes).toInt().coerceIn(2, 98)
                            } else {
                                ((downloaded / 250_000L).toInt() * 5 + 10).coerceIn(10, 95)
                            }
                            val now = System.currentTimeMillis()
                            if (pct != lastPct && (pct - lastPct >= 2 || now - lastEmitAt >= 180L)) {
                                lastPct = pct
                                lastEmitAt = now
                                val mbDone = String.format(java.util.Locale.US, "%.1f", downloaded / (1024.0 * 1024.0))
                                val statusLine = if (totalBytes > 0) {
                                    val mbTotal = String.format(java.util.Locale.US, "%.1f", totalBytes / (1024.0 * 1024.0))
                                    "Downloading update ($mbDone / $mbTotal MB)..."
                                } else {
                                    "Downloading update ($mbDone MB)..."
                                }
                                emitApkInstallProgress("downloading", pct, statusLine)
                            }
                        }
                    }
                }
                conn.disconnect()

                if (isDestroyedFlag) return@Thread

                // Verify downloaded file is an actual APK (ZIP signature 'PK' and >= 50KB)
                val header = ByteArray(2)
                val validApk = tempFile.exists() && tempFile.length() >= 50_000L &&
                    tempFile.inputStream().use { it.read(header) == 2 && header[0] == 'P'.code.toByte() && header[1] == 'K'.code.toByte() }

                if (!validApk) {
                    tempFile.delete()
                    emitApkInstallProgress("error", 0, "Invalid APK package received — tap Update Now to retry.")
                    return@Thread
                }

                if (finalFile.exists()) finalFile.delete()
                if (!tempFile.renameTo(finalFile)) {
                    tempFile.copyTo(finalFile, overwrite = true)
                    tempFile.delete()
                }

                emitApkInstallProgress("installing", 100, "Download complete! Opening Android installer...")
                runOnUiThread {
                    installDownloadedApk(finalFile)
                }
            } catch (_: Exception) {
                try {
                    tempFile?.delete()
                } catch (_: Exception) {
                    // Ignore cleanup error
                }
                emitApkInstallProgress("error", 0, "Download paused — tap Update Now to retry.")
            } finally {
                apkDownloadInProgress = false
            }
        }.start()
    }

    private fun installDownloadedApk(apkFile: File) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
            pendingInstallApkFile = apkFile
            emitApkInstallProgress(
                "permission_needed",
                100,
                "Enable 'Allow from this source' once — installer opens automatically right after."
            )
            try {
                val permIntent = Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:$packageName")
                )
                unknownSourcesLauncher.launch(permIntent)
            } catch (_: Exception) {
                launchApkInstaller(apkFile)
            }
            return
        }
        launchApkInstaller(apkFile)
    }

    private fun launchApkInstaller(apkFile: File) {
        try {
            val contentUri = FileProvider.getUriForFile(
                this,
                "${BuildConfig.APPLICATION_ID}.fileprovider",
                apkFile
            )
            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(contentUri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(installIntent)
            emitApkInstallProgress("installer_opened", 100, "Tap Update / Install on Android prompt to finish.")
        } catch (_: Exception) {
            emitApkInstallProgress("error", 100, "Unable to launch installer. Check app install permissions.")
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

    private val unknownSourcesLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) {
            val apkFile = pendingInstallApkFile
            if (apkFile != null && apkFile.exists()) {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || packageManager.canRequestPackageInstalls()) {
                    pendingInstallApkFile = null
                    launchApkInstaller(apkFile)
                } else {
                    emitApkInstallProgress(
                        "permission_needed",
                        100,
                        "Allow 'Install unknown apps' for VIBE TRIBE, then tap Allow & Install."
                    )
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

    private class VibeOrbitRingView(context: Context) : View(context) {
        private val density = context.resources.displayMetrics.density
        private var orbitDeg = 0f
        private var haloPulse = 0.5f
        private val shaderMatrix = Matrix()
        private var sweepShader: SweepGradient? = null

        private val glowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.FILL
        }
        private val ringPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 3.2f * density
            strokeCap = Paint.Cap.ROUND
        }
        private val innerTrackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 1.2f * density
            color = 0x28FFFFFF
        }

        private val orbitAnimator = ValueAnimator.ofFloat(0f, 360f).apply {
            duration = 2400L
            repeatCount = ValueAnimator.INFINITE
            interpolator = LinearInterpolator()
            addUpdateListener { anim ->
                orbitDeg = anim.animatedValue as Float
                invalidate()
            }
        }

        private val pulseAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 1600L
            repeatMode = ValueAnimator.REVERSE
            repeatCount = ValueAnimator.INFINITE
            interpolator = AccelerateDecelerateInterpolator()
            addUpdateListener { anim ->
                haloPulse = anim.animatedValue as Float
            }
        }

        fun startAnimations() {
            if (!orbitAnimator.isRunning) orbitAnimator.start()
            if (!pulseAnimator.isRunning) pulseAnimator.start()
        }

        fun stopAnimations() {
            orbitAnimator.cancel()
            pulseAnimator.cancel()
        }

        override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
            super.onSizeChanged(w, h, oldw, oldh)
            val cx = w / 2f
            val cy = h / 2f
            sweepShader = SweepGradient(
                cx,
                cy,
                intArrayOf(
                    0xFF8B5CF6.toInt(),
                    0xFFEC4899.toInt(),
                    0xFF60A5FA.toInt(),
                    0x448B5CF6,
                    0xFF8B5CF6.toInt()
                ),
                floatArrayOf(0f, 0.35f, 0.62f, 0.85f, 1f)
            )
        }

        override fun onDraw(canvas: Canvas) {
            super.onDraw(canvas)
            val cx = width / 2f
            val cy = height / 2f
            val maxR = minOf(cx, cy)

            val glowRadius = maxR * (0.86f + haloPulse * 0.14f)
            val glowAlpha = (70 + (haloPulse * 55)).toInt().coerceIn(50, 140)
            glowPaint.shader = RadialGradient(
                cx,
                cy,
                glowRadius.coerceAtLeast(1f),
                intArrayOf(
                    (glowAlpha shl 24) or 0x8B5CF6,
                    ((glowAlpha / 2) shl 24) or 0xEC4899,
                    0x00090614
                ),
                floatArrayOf(0f, 0.55f, 1f),
                Shader.TileMode.CLAMP
            )
            canvas.drawCircle(cx, cy, glowRadius, glowPaint)

            val ringRadius = maxR * 0.74f
            canvas.drawCircle(cx, cy, ringRadius, innerTrackPaint)

            sweepShader?.let { shader ->
                shaderMatrix.reset()
                shaderMatrix.setRotate(orbitDeg, cx, cy)
                shader.setLocalMatrix(shaderMatrix)
                ringPaint.shader = shader
                canvas.drawCircle(cx, cy, ringRadius, ringPaint)
            }
        }

        override fun onDetachedFromWindow() {
            stopAnimations()
            super.onDetachedFromWindow()
        }
    }

    private class VibeShimmerBarView(context: Context) : View(context) {
        private var sweepFraction = 0f
        private val trackRect = RectF()
        private val barRect = RectF()

        private val trackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.FILL
            color = 0xFF1A1433.toInt()
        }
        private val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 1f * context.resources.displayMetrics.density
            color = 0x22FFFFFF
        }
        private val pillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.FILL
        }

        private val sweepAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 1250L
            repeatMode = ValueAnimator.REVERSE
            repeatCount = ValueAnimator.INFINITE
            interpolator = AccelerateDecelerateInterpolator()
            addUpdateListener { anim ->
                sweepFraction = anim.animatedValue as Float
                invalidate()
            }
        }

        fun startAnimations() {
            if (!sweepAnimator.isRunning) sweepAnimator.start()
        }

        fun stopAnimations() {
            sweepAnimator.cancel()
        }

        override fun onDraw(canvas: Canvas) {
            super.onDraw(canvas)
            val w = width.toFloat()
            val h = height.toFloat()
            if (w <= 0f || h <= 0f) return

            val radius = h / 2f
            trackRect.set(0f, 0f, w, h)
            canvas.drawRoundRect(trackRect, radius, radius, trackPaint)
            canvas.drawRoundRect(trackRect, radius, radius, borderPaint)

            val pillWidth = w * 0.44f
            val travel = (w - pillWidth).coerceAtLeast(0f)
            val left = travel * sweepFraction
            val right = (left + pillWidth).coerceAtMost(w)

            barRect.set(left, 0f, right, h)
            pillPaint.shader = LinearGradient(
                left,
                0f,
                right,
                0f,
                intArrayOf(0xFF8B5CF6.toInt(), 0xFFEC4899.toInt(), 0xFF60A5FA.toInt()),
                floatArrayOf(0f, 0.55f, 1f),
                Shader.TileMode.CLAMP
            )
            canvas.drawRoundRect(barRect, radius, radius, pillPaint)
        }

        override fun onDetachedFromWindow() {
            stopAnimations()
            super.onDetachedFromWindow()
        }
    }

    private fun showStartupOverlay(statusMessage: String) {
        if (isDestroyedFlag || !::startupOverlay.isInitialized) return
        startupOverlay.animate().cancel()
        startupOverlay.alpha = 1f
        startupOverlay.visibility = View.VISIBLE
        startupStatusText.text = statusMessage
        orbitRingView?.startAnimations()
        shimmerBarView?.startAnimations()
    }

    private fun hideStartupOverlay(immediate: Boolean = false) {
        if (isDestroyedFlag || !::startupOverlay.isInitialized) return
        if (immediate) {
            startupOverlay.animate().cancel()
            startupOverlay.visibility = View.GONE
            startupOverlay.alpha = 1f
            orbitRingView?.stopAnimations()
            shimmerBarView?.stopAnimations()
            return
        }
        if (startupOverlay.visibility != View.VISIBLE) return
        startupOverlay.animate().cancel()
        startupOverlay.animate()
            .alpha(0f)
            .setDuration(280L)
            .withEndAction {
                if (!isDestroyedFlag) {
                    startupOverlay.visibility = View.GONE
                    startupOverlay.alpha = 1f
                    orbitRingView?.stopAnimations()
                    shimmerBarView?.stopAnimations()
                }
            }
            .start()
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
            showStartupOverlay("Connecting to your vibe...")
        }

        Thread {
            val pingUrl = "$origin/api/ping"
            val startedAt = System.currentTimeMillis()
            var serverReady = false
            var stage = 0
            var suspendedDetected = false

            // Wait briefly behind VIBE TRIBE studio splash (12s max so dead/suspended hosts never hang 55s)
            while (!isDestroyedFlag && System.currentTimeMillis() - startedAt < 12_000L) {
                try {
                    val conn = (java.net.URL(pingUrl).openConnection() as java.net.HttpURLConnection).apply {
                        instanceFollowRedirects = true
                        connectTimeout = 3_000
                        readTimeout = 3_000
                        requestMethod = "GET"
                        setRequestProperty("Cache-Control", "no-cache")
                    }
                    val code = conn.responseCode
                    val contentType = conn.contentType?.lowercase() ?: ""
                    val body = try {
                        conn.inputStream.bufferedReader().use { it.readText() }
                    } catch (_: Exception) {
                        try {
                            conn.errorStream?.bufferedReader()?.use { it.readText() } ?: ""
                        } catch (_: Exception) {
                            ""
                        }
                    } finally {
                        conn.disconnect()
                    }
                    if (code == 200 && contentType.contains("application/json") && body.contains("\"ok\":true")) {
                        serverReady = true
                        break
                    }
                    if (body.contains("suspended", ignoreCase = true) || code == 402 || code == 451) {
                        suspendedDetected = true
                        break
                    }
                } catch (_: Exception) {
                    // Server waking or temporary network glitch
                }

                val elapsedSec = (System.currentTimeMillis() - startedAt) / 1000L
                if (!isDestroyedFlag) {
                    if (elapsedSec >= 7L && stage < 2) {
                        stage = 2
                        runOnUiThread {
                            startupStatusText.text = "Almost ready — syncing your tribe..."
                        }
                    } else if (elapsedSec >= 3L && stage < 1) {
                        stage = 1
                        runOnUiThread {
                            startupStatusText.text = "Preparing your live feed & messages..."
                        }
                    }
                }
                try {
                    Thread.sleep(750L)
                } catch (_: InterruptedException) {
                    break
                }
            }

            if (!isDestroyedFlag) {
                runOnUiThread {
                    if (suspendedDetected) {
                        hideStartupOverlay(immediate = true)
                        webView.visibility = View.GONE
                        offlinePanel.visibility = View.VISIBLE
                        return@runOnUiThread
                    }
                    if (serverReady) {
                        startupStatusText.text = "Opening VIBE TRIBE..."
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

        val density = resources.displayMetrics.density

        val root = SwipeRefreshLayout(this).also {
            it.setColorSchemeColors(0xFF8B5CF6.toInt(), 0xFFEC4899.toInt())
            it.isEnabled = false
            it.setOnChildScrollUpCallback { _, _ -> true }
        }
        swipeRefresh = root

        val container = FrameLayout(this)
        webView = WebView(this)
        offlinePanel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding((28 * density).toInt(), (28 * density).toInt(), (28 * density).toInt(), (28 * density).toInt())
            setBackgroundColor(0xFF090614.toInt())
            visibility = View.GONE

            val title = TextView(this@MainActivity).apply {
                text = "VIBE TRIBE"
                textSize = 24f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
                setTextColor(0xFFFFFFFF.toInt())
                gravity = Gravity.CENTER
            }
            val msg = TextView(this@MainActivity).apply {
                text = "Unable to connect right now. Check your internet connection and tap Retry."
                textSize = 14f
                setTextColor(0xFFCBD5E1.toInt())
                gravity = Gravity.CENTER
                setPadding(0, (12 * density).toInt(), 0, (24 * density).toInt())
            }
            val retryBtnBg = GradientDrawable(
                GradientDrawable.Orientation.LEFT_RIGHT,
                intArrayOf(0xFF8B5CF6.toInt(), 0xFFEC4899.toInt())
            ).apply {
                cornerRadius = 24f * density
            }
            val retryBtn = Button(this@MainActivity).apply {
                text = "Retry Connection"
                background = retryBtnBg
                setTextColor(0xFFFFFFFF.toInt())
                isAllCaps = false
                setPadding((28 * density).toInt(), (12 * density).toInt(), (28 * density).toInt(), (12 * density).toInt())
                setOnClickListener {
                    warmUpAndLoad(resolveLaunchUrl(intent))
                }
            }
            addView(title)
            addView(msg)
            addView(retryBtn)
        }

        val nebulaBackground = GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            intArrayOf(0xFF140B2E.toInt(), 0xFF090614.toInt(), 0xFF120826.toInt())
        )

        startupOverlay = FrameLayout(this).apply {
            background = nebulaBackground
            visibility = View.VISIBLE

            val centerLockup = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                setPadding((32 * density).toInt(), (32 * density).toInt(), (32 * density).toInt(), (32 * density).toInt())

                val haloStageSize = (152 * density).toInt()
                val iconStage = FrameLayout(this@MainActivity).apply {
                    layoutParams = LinearLayout.LayoutParams(haloStageSize, haloStageSize).apply {
                        bottomMargin = (18 * density).toInt()
                    }
                }

                val ring = VibeOrbitRingView(this@MainActivity).apply {
                    layoutParams = FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT,
                        FrameLayout.LayoutParams.MATCH_PARENT
                    )
                }
                orbitRingView = ring

                val iconFrameSize = (92 * density).toInt()
                val iconCardBg = GradientDrawable().apply {
                    shape = GradientDrawable.RECTANGLE
                    cornerRadius = 24f * density
                    setColor(0xFF0E0A1D.toInt())
                    setStroke((1.5f * density).toInt(), 0x44FFFFFF)
                }
                val iconContainer = FrameLayout(this@MainActivity).apply {
                    background = iconCardBg
                    clipToOutline = true
                    layoutParams = FrameLayout.LayoutParams(iconFrameSize, iconFrameSize, Gravity.CENTER)
                    val innerPad = (3 * density).toInt()
                    setPadding(innerPad, innerPad, innerPad, innerPad)

                    val icon = ImageView(this@MainActivity).apply {
                        setImageResource(R.mipmap.ic_launcher)
                        scaleType = ImageView.ScaleType.CENTER_CROP
                        background = GradientDrawable().apply {
                            cornerRadius = 21f * density
                        }
                        clipToOutline = true
                        layoutParams = FrameLayout.LayoutParams(
                            FrameLayout.LayoutParams.MATCH_PARENT,
                            FrameLayout.LayoutParams.MATCH_PARENT
                        )
                    }
                    addView(icon)
                }

                iconStage.addView(ring)
                iconStage.addView(iconContainer)

                val title = TextView(this@MainActivity).apply {
                    text = "VIBE TRIBE"
                    textSize = 28f
                    letterSpacing = 0.06f
                    setTypeface(typeface, android.graphics.Typeface.BOLD)
                    setTextColor(0xFFFFFFFF.toInt())
                    gravity = Gravity.CENTER
                }
                val subtitle = TextView(this@MainActivity).apply {
                    text = "Your World, Your People."
                    textSize = 14f
                    setTextColor(0xFFF472B6.toInt())
                    gravity = Gravity.CENTER
                    setPadding(0, (6 * density).toInt(), 0, (24 * density).toInt())
                }

                val shimmerBar = VibeShimmerBarView(this@MainActivity).apply {
                    layoutParams = LinearLayout.LayoutParams(
                        (196 * density).toInt(),
                        (6 * density).toInt()
                    )
                }
                shimmerBarView = shimmerBar

                startupStatusText = TextView(this@MainActivity).apply {
                    text = "Connecting to your vibe..."
                    textSize = 12.5f
                    setTextColor(0xFFC4B5FD.toInt())
                    gravity = Gravity.CENTER
                    setPadding(0, (14 * density).toInt(), 0, 0)
                }

                addView(iconStage)
                addView(title)
                addView(subtitle)
                addView(shimmerBar)
                addView(startupStatusText)
            }

            val signatureText = TextView(this@MainActivity).apply {
                text = "CRAFTED BY SUDIP DUTTA"
                textSize = 11f
                letterSpacing = 0.14f
                setTextColor(0x99C4B5FD.toInt())
                gravity = Gravity.CENTER
                layoutParams = FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.WRAP_CONTENT,
                    FrameLayout.LayoutParams.WRAP_CONTENT,
                    Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
                ).apply {
                    bottomMargin = (28 * density).toInt()
                }
            }

            addView(
                centerLockup,
                FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.WRAP_CONTENT,
                    Gravity.CENTER
                )
            )
            addView(signatureText)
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

                val lowerUrlStr = url.toString().lowercase()
                val host = url.host?.lowercase() ?: ""
                val isApkDownloadTarget =
                    lowerUrlStr.contains("/download-apk") ||
                    lowerUrlStr.contains("/api/apk/download") ||
                    lowerUrlStr.contains("/api/apk/stream") ||
                    lowerUrlStr.endsWith(".apk") ||
                    lowerUrlStr.contains(".apk?") ||
                    (host == "drive.google.com" && lowerUrlStr.contains("export=download")) ||
                    (host.contains("github.com") && lowerUrlStr.contains("/releases/"))

                if (isApkDownloadTarget) {
                    startInAppApkDownloadAndInstall(url.toString())
                    return true
                }

                val isAppOrAuthHost =
                    host == configuredHost.lowercase() ||
                    host == "www.${configuredHost.lowercase()}" ||
                    host == "vibetribeofficial.in" ||
                    host == "www.vibetribeofficial.in"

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
                    val isColdBootHtml =
                        title.contains("Application Loading", ignoreCase = true) ||
                        (title.contains("Render", ignoreCase = true) && title.contains("loading", ignoreCase = true))
                    if (isColdBootHtml) {
                        showStartupOverlay("Preparing your live feed & messages...")
                        view.postDelayed({
                            if (!isDestroyedFlag) {
                                warmUpAndLoad(url ?: resolveLaunchUrl(intent))
                            }
                        }, 1_800L)
                    } else {
                        startupStatusText.text = "Welcome to VIBE TRIBE"
                        hideStartupOverlay(immediate = false)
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
                    hideStartupOverlay(immediate = true)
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
            val lowerUrl = url.lowercase()
            val lowerMime = (mimetype ?: "").lowercase()
            val isApkTarget =
                lowerUrl.endsWith(".apk") ||
                    lowerUrl.contains("/download-apk") ||
                    lowerMime == "application/vnd.android.package-archive"
            if (isApkTarget) {
                startInAppApkDownloadAndInstall(url)
                return@setDownloadListener
            }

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
                Toast.makeText(this, "Download started or saved in app.", Toast.LENGTH_SHORT).show()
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
        orbitRingView?.stopAnimations()
        shimmerBarView?.stopAnimations()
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
