package org.picu.collector

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder
import android.os.PowerManager

/** Keeps the app alive while a collection is running (screen may dim, other apps may be used). */
class CollectorService : Service() {
    private var lock: PowerManager.WakeLock? = null
    private var runner: BgRunner? = null

    /** called by the background runner when it has finished */
    fun finishRun() {
        runner = null
        try { stopForeground(STOP_FOREGROUND_REMOVE) } catch (_: Exception) {}
        stopSelf()
    }

    companion object {
        /** update the ongoing notification with the run's progress (safe to call from anywhere) */
        fun update(ctx: android.content.Context, pct: Int, text: String) {
            try {
                val nm = ctx.getSystemService(NotificationManager::class.java)
                val pi = PendingIntent.getActivity(ctx, 0, Intent(ctx, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
                val n = Notification.Builder(ctx, "run")
                    .setSmallIcon(android.R.drawable.stat_sys_download)
                    .setContentTitle("PICU Reports")
                    .setContentText(text)
                    .setProgress(100, pct.coerceIn(0, 100), false)
                    .setContentIntent(pi)
                    .setOngoing(true)
                    .setOnlyAlertOnce(true)
                    .build()
                nm.notify(1, n)
            } catch (_: Exception) {}
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel("run", "Update running", NotificationManager.IMPORTANCE_LOW))
        val pi = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val n = Notification.Builder(this, "run")
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle("PICU Reports")
            .setContentText(if (intent?.action == AutoCollect.ACTION) "Updating reports in the background…" else "Updating reports from e-Sushrut…")
            .setContentIntent(pi)
            .setOngoing(true)
            .build()
        startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        if (lock == null) {
            val pm = getSystemService(PowerManager::class.java)
            lock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "reportcollector:run").also { it.acquire(6 * 60 * 60 * 1000L) }
        }
        if (intent?.action == AutoCollect.ACTION && runner == null) {
            runner = BgRunner(this)
            runner?.start()
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        try { lock?.let { if (it.isHeld) it.release() } } catch (_: Exception) {}
        lock = null
        super.onDestroy()
    }
}
