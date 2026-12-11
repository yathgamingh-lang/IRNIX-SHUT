package com.irnix.rivalri.services

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.util.Base64
import com.irnix.rivalri.MainActivity
import com.irnix.rivalri.network.ConnectorWebSocketClient
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer

class ScreenShareService : Service() {

    private var mediaProjection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null
    private var handlerThread: HandlerThread? = null
    private var workerHandler: Handler? = null
    private var lastFrameSentAtMs = 0L

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopProjectionInternal("Stopped by user on IRNIX RIVALRI.")
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_START -> {
                val resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED)
                @Suppress("DEPRECATION")
                val data: Intent? = intent.getParcelableExtra(EXTRA_RESULT_DATA)
                if (resultCode != Activity.RESULT_OK || data == null) {
                    stopSelf()
                    return START_NOT_STICKY
                }
                startForeground(NOTIFICATION_ID, buildNotification())
                beginProjection(resultCode, data)
            }
        }
        return START_STICKY
    }

    private fun beginProjection(resultCode: Int, data: Intent) {
        val mpm = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        mediaProjection = mpm.getMediaProjection(resultCode, data) ?: run {
            stopSelf()
            return
        }

        hasProjectionConsent = true
        isRunning = true

        mediaProjection?.registerCallback(object : MediaProjection.Callback() {
            override fun onStop() {
                stopProjectionInternal("Android MediaProjection session ended.")
                stopSelf()
            }
        }, null)

        val metrics = resources.displayMetrics
        val (targetWidth, targetHeight) = when (activeQuality) {
            "low" -> Pair(540, (540f * metrics.heightPixels / metrics.widthPixels).toInt().coerceAtLeast(360))
            "high" -> Pair(1080, (1080f * metrics.heightPixels / metrics.widthPixels).toInt().coerceAtLeast(720))
            else -> Pair(720, (720f * metrics.heightPixels / metrics.widthPixels).toInt().coerceAtLeast(480))
        }

        handlerThread = HandlerThread("irnix-screen-encoder").apply { start() }
        workerHandler = Handler(handlerThread!!.looper)

        imageReader = ImageReader.newInstance(targetWidth, targetHeight, PixelFormat.RGBA_8888, 2)
        imageReader?.setOnImageAvailableListener({ reader ->
            val now = System.currentTimeMillis()
            val minIntervalMs = (1000L / activeMaxFps.coerceIn(2, 20))
            val image = reader.acquireLatestImage() ?: return@setOnImageAvailableListener
            try {
                if (now - lastFrameSentAtMs < minIntervalMs) return@setOnImageAvailableListener
                lastFrameSentAtMs = now

                val planes = image.planes
                val buffer: ByteBuffer = planes[0].buffer
                val pixelStride = planes[0].pixelStride
                val rowStride = planes[0].rowStride
                val rowPadding = rowStride - pixelStride * targetWidth

                val bitmap = Bitmap.createBitmap(
                    targetWidth + rowPadding / pixelStride,
                    targetHeight,
                    Bitmap.Config.ARGB_8888,
                )
                bitmap.copyPixelsFromBuffer(buffer)
                val cropped = Bitmap.createBitmap(bitmap, 0, 0, targetWidth, targetHeight)
                if (cropped !== bitmap) bitmap.recycle()

                val jpegOut = ByteArrayOutputStream()
                val jpegQuality = when (activeQuality) {
                    "low" -> 42
                    "high" -> 76
                    else -> 58
                }
                cropped.compress(Bitmap.CompressFormat.JPEG, jpegQuality, jpegOut)
                cropped.recycle()

                val b64 = Base64.encodeToString(jpegOut.toByteArray(), Base64.NO_WRAP)
                ConnectorWebSocketClient.get(applicationContext)
                    .sendScreenFrame(b64, targetWidth, targetHeight, activeMaxFps, activeQuality)
            } finally {
                image.close()
            }
        }, workerHandler)

        virtualDisplay = mediaProjection?.createVirtualDisplay(
            "IRNIX-RIVALRI-Stream",
            targetWidth,
            targetHeight,
            metrics.densityDpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            imageReader!!.surface,
            null,
            workerHandler,
        )

        ConnectorWebSocketClient.get(applicationContext).sendHeartbeat()
    }

    private fun stopProjectionInternal(reason: String) {
        isRunning = false
        hasProjectionConsent = false
        runCatching { virtualDisplay?.release() }
        runCatching { imageReader?.close() }
        runCatching { mediaProjection?.stop() }
        runCatching { handlerThread?.quitSafely() }
        virtualDisplay = null
        imageReader = null
        mediaProjection = null
        handlerThread = null
        ConnectorWebSocketClient.get(applicationContext).sendScreenStopped(reason)
    }

    private fun buildNotification(): Notification {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            nm.createNotificationChannel(
                NotificationChannel(
                    CHANNEL_ID,
                    "IRNIX Live Screen Sharing",
                    NotificationManager.IMPORTANCE_LOW,
                ),
            )
        }

        val openIntent = PendingIntent.getActivity(
            this,
            1,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE,
        )
        val stopIntent = PendingIntent.getService(
            this,
            2,
            Intent(this, ScreenShareService::class.java).apply { action = ACTION_STOP },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        return builder
            .setContentTitle("IRNIX RIVALRI Live Screen Active")
            .setContentText("Streaming screen to paired IRNIX CAPITAL desktop.")
            .setSmallIcon(android.R.drawable.ic_menu_view)
            .setOngoing(true)
            .setContentIntent(openIntent)
            .addAction(
                Notification.Action.Builder(
                    null,
                    "Stop Sharing",
                    stopIntent,
                ).build(),
            )
            .build()
    }

    override fun onDestroy() {
        stopProjectionInternal("Screen share service terminated.")
        super.onDestroy()
    }

    companion object {
        const val ACTION_START = "com.irnix.rivalri.action.START_SCREEN_SHARE"
        const val ACTION_STOP = "com.irnix.rivalri.action.STOP_SCREEN_SHARE"
        const val EXTRA_RESULT_CODE = "result_code"
        const val EXTRA_RESULT_DATA = "result_data"
        private const val CHANNEL_ID = "irnix_screen_share"
        private const val NOTIFICATION_ID = 4201

        @Volatile
        var isRunning: Boolean = false
            private set

        @Volatile
        var hasProjectionConsent: Boolean = false
            private set

        @Volatile
        private var activeQuality: String = "medium"

        @Volatile
        private var activeMaxFps: Int = 10

        fun updateEncodingProfile(quality: String, maxFps: Int) {
            activeQuality = quality
            activeMaxFps = maxFps.coerceIn(2, 20)
        }
    }
}
