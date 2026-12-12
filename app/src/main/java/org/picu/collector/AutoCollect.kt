package org.picu.collector

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import java.util.Calendar

/** The daily schedule. An "alarm clock" alarm is used because Android lets it start the background collection reliably. */
object AutoCollect {
    const val ACTION = "org.picu.collector.AUTO_RUN"
    @Volatile var fgRunning = false

    fun sp(ctx: Context) = ctx.getSharedPreferences("settings", Context.MODE_PRIVATE)
    fun enabled(ctx: Context) = sp(ctx).getBoolean("autoOn", false)
    fun hour(ctx: Context) = sp(ctx).getInt("autoH", 6)
    fun minute(ctx: Context) = sp(ctx).getInt("autoM", 30)

    private fun pending(ctx: Context): PendingIntent =
        PendingIntent.getBroadcast(ctx, 11, Intent(ctx, AutoReceiver::class.java).setAction(ACTION), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    fun schedule(ctx: Context) {
        val am = ctx.getSystemService(AlarmManager::class.java)
        val pi = pending(ctx)
        if (!enabled(ctx)) { am.cancel(pi); return }
        val c = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, hour(ctx)); set(Calendar.MINUTE, minute(ctx)); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
            if (timeInMillis <= System.currentTimeMillis() + 30000) add(Calendar.DAY_OF_YEAR, 1)
        }
        val show = PendingIntent.getActivity(ctx, 7, Intent(ctx, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        am.setAlarmClock(AlarmManager.AlarmClockInfo(c.timeInMillis, show), pi)
    }

    fun nextText(ctx: Context): String = String.format("%02d:%02d", hour(ctx), minute(ctx))
}

class AutoReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        when (intent.action) {
            AutoCollect.ACTION -> {
                AutoCollect.schedule(ctx)                       // plan tomorrow's run first
                try {
                    ctx.startForegroundService(Intent(ctx, CollectorService::class.java).setAction(AutoCollect.ACTION))
                } catch (_: Exception) {
                    Notif.post(ctx, Notif.CH_INFO, 2001, "Time to update reports", "Android did not allow the background run. Tap to open the app, then use Update > Update now.")
                }
            }
            Intent.ACTION_BOOT_COMPLETED -> AutoCollect.schedule(ctx)
        }
    }
}
