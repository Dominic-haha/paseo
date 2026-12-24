package com.moodytiger.sync

import android.content.Intent
import android.util.Log
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class MTBackgroundSyncModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private val refresh = object : Runnable {
    override fun run() {
      if (!MessageSyncService.running) return
      sendEvent("onSyncTick", emptyMap<String, Any>())
      main.postDelayed(this, 30000)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("MTBackgroundSync")
    Events("onSyncTick")
    OnActivityEntersBackground {
      main.removeCallbacks(refresh)
      if (MessageSyncService.running) main.postDelayed(refresh, 30000)
    }
    OnActivityEntersForeground { main.removeCallbacks(refresh) }
    OnDestroy { main.removeCallbacks(refresh) }
    AsyncFunction("setEnabled") { enabled: Boolean ->
      val context = appContext.reactContext?.applicationContext ?: return@AsyncFunction
      val service = Intent(context, MessageSyncService::class.java)
      if (!enabled) {
        context.stopService(service)
      } else {
        try {
          context.startForegroundService(service)
        } catch (e: RuntimeException) {
          Log.w("MTMessageSync", "Service start unavailable: " + e.javaClass.simpleName)
        }
      }
      Unit
    }.runOnQueue(Queues.MAIN)
  }
}
