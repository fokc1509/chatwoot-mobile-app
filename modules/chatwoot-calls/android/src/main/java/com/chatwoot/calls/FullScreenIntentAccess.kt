package com.chatwoot.calls

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log

// Android 14 can deny full-screen notifications, and the call then rings with the screen off.
internal object FullScreenIntentAccess {
  private const val TAG = "ChatwootCalls"

  fun isAllowed(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return true
    return context.getSystemService(NotificationManager::class.java)?.canUseFullScreenIntent() == true
  }

  // Some manufacturers lack the dedicated page, so the closest one that exists opens.
  fun openSettings(context: Context) {
    settingsPages(context.packageName).any { page -> launch(context, page) }
  }

  private fun settingsPages(packageName: String): List<Intent> {
    val packageUri = Uri.fromParts("package", packageName, null)
    val pages = mutableListOf<Intent>()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      pages.add(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, packageUri))
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      pages.add(
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
      )
    }
    pages.add(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri))
    return pages
  }

  private fun launch(context: Context, page: Intent): Boolean =
    try {
      context.startActivity(page.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      true
    } catch (e: Exception) {
      Log.w(TAG, "settings page not available: ${page.action}", e)
      false
    }
}
