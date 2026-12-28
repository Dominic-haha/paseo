package com.moodytiger.sync

import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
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

  private var stopWatching: (() -> Unit)? = null

  private fun watchPath() {
    if (stopWatching != null) return
    val manager = appContext.reactContext?.getSystemService(ConnectivityManager::class.java) ?: return
    val callback = object : ConnectivityManager.NetworkCallback() {
      private var previous = manager.activeNetwork
      override fun onAvailable(network: Network) {
        if (network != previous) sendEvent("onNetworkChange", emptyMap<String, Any>())
        previous = network
      }
      override fun onLost(network: Network) {
        if (previous == network) previous = null
      }
    }
    try {
      manager.registerDefaultNetworkCallback(callback, main)
      stopWatching = { manager.unregisterNetworkCallback(callback) }
    } catch (e: RuntimeException) {
      Log.w("MTMessageSync", "Network observer unavailable: " + e.javaClass.simpleName)
    }
  }

  private fun stopWatchingPath() {
    stopWatching?.invoke()
    stopWatching = null
  }

  override fun definition() = ModuleDefinition {
    Name("MTBackgroundSync")
    Events("onSyncTick", "onNetworkChange")
    OnStartObserving("onNetworkChange") { main.post { watchPath() } }
    OnStopObserving("onNetworkChange") { main.post { stopWatchingPath() } }
    OnActivityEntersBackground {
      main.removeCallbacks(refresh)
      if (MessageSyncService.running) main.postDelayed(refresh, 30000)
    }
    OnActivityEntersForeground { main.removeCallbacks(refresh) }
    OnDestroy {
      main.removeCallbacks(refresh)
      main.post { stopWatchingPath() }
    }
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
