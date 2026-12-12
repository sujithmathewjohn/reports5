package org.picu.collector

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build

object Notif {
    const val CH_ALERT = "alerts"
    const val CH_INFO = "info"

    fun ensure(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        val a = NotificationChannel(CH_ALERT, "Critical results", NotificationManager.IMPORTANCE_HIGH)
        a.description = "Positive cultures and critical lab values"
        a.enableVibration(true)
        nm.createNotificationChannel(a)
        nm.createNotificationChannel(NotificationChannel(CH_INFO, "Update summary", NotificationManager.IMPORTANCE_DEFAULT))
    }

    /** cr = open that patient's reports when tapped; sendNew = send the newly collected reports to the dashboard when tapped */
    fun post(ctx: Context, channel: String, id: Int, title: String, text: String, cr: String = "", sendNew: Boolean = false) {
        if (Build.VERSION.SDK_INT >= 33 && ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        ensure(ctx)
        val i = Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        if (cr.isNotEmpty()) i.putExtra("cr", cr)
        if (sendNew) i.putExtra("sendNew", true)
        val pi = PendingIntent.getActivity(ctx, id, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val n = Notification.Builder(ctx, channel)
            .setSmallIcon(if (channel == CH_ALERT) android.R.drawable.ic_dialog_alert else android.R.drawable.stat_sys_download_done)
            .setContentTitle(title)
            .setContentText(text.lineSequence().firstOrNull() ?: "")
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setContentIntent(pi)
            .setAutoCancel(true)
            .build()
        ctx.getSystemService(NotificationManager::class.java).notify(id, n)
    }
}
