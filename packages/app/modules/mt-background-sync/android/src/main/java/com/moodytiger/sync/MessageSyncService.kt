package com.moodytiger.sync

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.os.IBinder
import android.util.Log

/** Shares the existing app process and encrypted connection. No second client or stored pairing key. */
class MessageSyncService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == STOP) {
      stopSelf()
      return START_NOT_STICKY
    }
    val channel = "mt-message-sync"
    val manager = getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(
      NotificationChannel(channel, getString(R.string.mt_sync_title), NotificationManager.IMPORTANCE_LOW)
    )
    val options = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    val stop = PendingIntent.getService(this, 0, Intent(this, javaClass).setAction(STOP), options)
    val notification = Notification.Builder(this, channel)
      .setSmallIcon(android.R.drawable.stat_notify_sync)
      .setContentTitle(getString(R.string.mt_sync_title))
      .setContentText(getString(R.string.mt_sync_body))
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setShowWhen(false)
      .addAction(Notification.Action.Builder(null, getString(R.string.mt_sync_stop), stop).build())
    packageManager.getLaunchIntentForPackage(packageName)?.let {
      notification.setContentIntent(PendingIntent.getActivity(this, 0, it, options))
    }
    try {
      startForeground(4712, notification.build())
      running = true
    } catch (e: RuntimeException) {
      // A background transition can race the OS foreground-service start check.
      Log.w("MTMessageSync", "Foreground sync unavailable: " + e.javaClass.simpleName)
      stopSelf()
    }
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    running = false
    super.onDestroy()
  }

  companion object {
    @Volatile var running = false
      private set
    private const val STOP = "com.moodytiger.sync.STOP"
  }
}
