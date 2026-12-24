package com.jmcomic.gui

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat

/**
 * 前台服务：下载期间挂一个常驻通知，避免 App 被系统回收。
 *
 * Python 侧只负责发事件，Kotlin 侧收到 download_start / download_progress /
 * download_done 时调用这里的 start / update / stop。
 */
class DownloadService : Service() {

    companion object {
        const val CHANNEL_ID = "jm_download"
        const val NOTIF_ID = 1001
        const val EXTRA_TEXT = "text"

        private const val ACTION_START = "com.jmcomic.gui.DL_START"
        private const val ACTION_UPDATE = "com.jmcomic.gui.DL_UPDATE"
        private const val ACTION_STOP = "com.jmcomic.gui.DL_STOP"

        fun start(context: Context, text: String) = send(context, ACTION_START, text)
        fun update(context: Context, text: String) = send(context, ACTION_UPDATE, text)

        fun stop(context: Context) {
            val i = Intent(context, DownloadService::class.java).setAction(ACTION_STOP)
            runCatching { context.startService(i) }
        }

        private fun send(context: Context, action: String, text: String) {
            val i = Intent(context, DownloadService::class.java)
                .setAction(action)
                .putExtra(EXTRA_TEXT, text)
            runCatching {
                // 只有 START 需要 startForegroundService（必须 5 秒内 startForeground）。
                // UPDATE / STOP 时服务已经在前台，用 startService 即可，
                // 避免 Android 12+ 对「后台启动前台服务」的限制误伤。
                if (action == ACTION_START && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(i)
                } else {
                    context.startService(i)
                }
            }
        }
    }

    private var wakeLock: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        ensureChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                releaseWakeLock()
                stopForegroundCompat()
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_START -> {
                acquireWakeLock()
                val text = intent.getStringExtra(EXTRA_TEXT) ?: "正在下载…"
                startForeground(NOTIF_ID, buildNotification(text))
            }
            else -> {
                // UPDATE：服务已经在前台，只刷新通知文字
                val text = intent?.getStringExtra(EXTRA_TEXT) ?: "正在下载…"
                startForeground(NOTIF_ID, buildNotification(text))
            }
        }
        // 进程重建时先由 MainActivity 恢复 Python/WebView，桥接层随后读取
        // 持久化任务并发出 downloadStarted，再重新启动本服务；仅拉起服务
        // 自身无法重建下载上下文，反而可能留下孤立的通知。
        return START_NOT_STICKY
    }

    /**
     * 下载期间持有 PARTIAL_WAKE_LOCK：熄屏后 CPU 仍能跑 Python 下载线程。
     * 只保证 CPU，不亮屏；2 小时超时兜底，避免异常退出时永久持锁。
     */
    private fun acquireWakeLock() {
        if (wakeLock?.isHeld == true) return
        try {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(
                PowerManager.PARTIAL_WAKE_LOCK, "jmcomic:download"
            ).apply { setReferenceCounted(false) }
            wakeLock?.acquire(2 * 60 * 60 * 1000L)
        } catch (ignore: Throwable) {
            wakeLock = null
        }
    }

    private fun releaseWakeLock() {
        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (ignore: Throwable) {
        }
        wakeLock = null
    }

    override fun onDestroy() {
        releaseWakeLock()
        super.onDestroy()
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (mgr.getNotificationChannel(CHANNEL_ID) != null) return
        val ch = NotificationChannel(
            CHANNEL_ID, "下载进度", NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "显示本子下载进度"
            setShowBadge(false)
        }
        mgr.createNotificationChannel(ch)
    }

    private fun buildNotification(text: String): Notification {
        val tap = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("JM-Aimlabs")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(tap)
            .build()
    }

    private fun stopForegroundCompat() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
    }
}
