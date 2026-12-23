package com.moodytiger.updates

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.core.content.FileProvider
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.net.URL
import java.security.MessageDigest
import javax.net.ssl.HttpsURLConnection
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

private const val APP_ID = "com.moodytiger.agentos.preview"
private const val CHANNEL = "https://github.com/Dominic-haha/paseo/releases/download"
private const val APK_MIME = "application/vnd.android.package-archive"

class TabletUpdateModule : Module() {
  private val lock = Mutex()
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.AppContextLost()

  override fun definition() = ModuleDefinition {
    Name("MoodyTigerUpdates")
    Events("progress")

    Constant("installedCode") {
      context.packageManager.getPackageInfo(context.packageName, 0).longVersionCode.toInt()
    }

    AsyncFunction("download") Coroutine { code: Int, size: Int, digest: String ->
      withContext(Dispatchers.IO) {
        lock.withLock {
          val apk = target(code, size, digest)
          if (apk.isFile && runCatching { verify(apk, code, size, digest) }.isSuccess) return@withLock
          val partial = File(apk.parentFile, "download.part.apk")
          try {
            apk.parentFile?.listFiles()?.forEach { it.delete() }
            fetch(partial, code, size)
            verify(partial, code, size, digest)
            check(partial.renameTo(apk))
          } finally {
            partial.delete()
          }
        }
      }
    }

    AsyncFunction("install") Coroutine { code: Int, size: Int, digest: String ->
      withContext(Dispatchers.IO) {
        lock.withLock {
          val apk = target(code, size, digest)
          verify(apk, code, size, digest)
          withContext(Dispatchers.Main) {
            val activity = requireNotNull(appContext.currentActivity)
            if (!activity.packageManager.canRequestPackageInstalls()) {
              activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$APP_ID")))
              false
            } else {
              // Expo already exposes internal cache files via a non-exported FileProvider.
              val uri = FileProvider.getUriForFile(activity, "$APP_ID.FileSystemFileProvider", apk)
              activity.startActivity(Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, APK_MIME)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
              })
              true
            }
          }
        }
      }
    }
  }

  private fun target(code: Int, size: Int, digest: String): File {
    check(context.packageName == APP_ID)
    require(code > context.packageManager.getPackageInfo(APP_ID, 0).longVersionCode)
    require(size in 1..(512 * 1024 * 1024) && digest.matches(Regex("[0-9a-f]{64}")))
    val directory = File(context.cacheDir, "tablet-updates")
    check(directory.isDirectory || directory.mkdirs())
    return File(directory, "update-$code.apk")
  }

  private fun fetch(file: File, code: Int, size: Int) {
    var url = URL("$CHANNEL/mt-pad-$code/MoodyTiger-Agent-OS-$code-arm64.apk")
    repeat(5) {
      require(url.protocol == "https" && url.host in setOf("github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"))
      val connection = url.openConnection() as HttpsURLConnection
      try {
        connection.instanceFollowRedirects = false
        connection.connectTimeout = 20000
        connection.readTimeout = 45000
        connection.setRequestProperty("Accept-Encoding", "identity")
        when (connection.responseCode) {
          301, 302, 303, 307, 308 -> url = URL(url, requireNotNull(connection.getHeaderField("Location")))
          200 -> {
            connection.inputStream.buffered().use { input ->
              file.outputStream().use { output ->
                val buffer = ByteArray(64 * 1024)
                var total = 0L
                var previous = -1
                while (true) {
                  val bytes = input.read(buffer)
                  if (bytes < 0) break
                  total += bytes
                  check(total <= size)
                  output.write(buffer, 0, bytes)
                  val percent = (100 * total / size).toInt()
                  if (previous != percent) {
                    sendEvent("progress", mapOf("percent" to percent))
                    previous = percent
                  }
                }
              }
            }
            return
          }
          else -> error("Download failed: HTTP ${connection.responseCode}")
        }
      } finally {
        connection.disconnect()
      }
    }
    error("Too many redirects")
  }

  private fun verify(file: File, code: Int, size: Int, digest: String) {
    check(file.length() == size.toLong())
    val hash = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input ->
      val buffer = ByteArray(64 * 1024)
      while (true) {
        val bytes = input.read(buffer)
        if (bytes < 0) break
        hash.update(buffer, 0, bytes)
      }
    }
    check(hash.digest().joinToString("") { "%02x".format(it) } == digest)
    val pm = context.packageManager
    val flags = PackageManager.GET_SIGNING_CERTIFICATES
    val installed = pm.getPackageInfo(APP_ID, flags)
    val candidate = requireNotNull(pm.getPackageArchiveInfo(file.absolutePath, flags))
    check(candidate.packageName == APP_ID && candidate.longVersionCode == code.toLong())
    val signers = requireNotNull(installed.signingInfo).apkContentsSigners
    check(signers.isNotEmpty() && signers.contentEquals(requireNotNull(candidate.signingInfo).apkContentsSigners))
  }
}
