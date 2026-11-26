package com.tipstars.app.service

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.tipstars.app.MainActivity
import com.tipstars.app.R

/**
 * Push notification coordinator for TIPSTARS Android.
 * Creates notification channels, handles incoming push payloads / local notification display,
 * and opens deep links directly inside MainActivity.
 */
object TipstarsPushCoordinator {

    const val CHANNEL_TIPS = "tipstars_tips_channel"
    const val CHANNEL_PAYOUTS = "tipstars_payouts_channel"

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val tipsChannel = NotificationChannel(
                CHANNEL_TIPS,
                "Tips & Creator Updates",
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply {
                description = "Notifications when tips are verified or creators publish updates"
            }
            val payoutsChannel = NotificationChannel(
                CHANNEL_PAYOUTS,
                "Payouts & Security Alerts",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Withdrawal updates, KYC/KYB reviews, and account security alerts"
            }
            manager.createNotificationChannel(tipsChannel)
            manager.createNotificationChannel(payoutsChannel)
        }
    }

    fun showNotification(
        context: Context,
        notificationId: Int,
        title: String,
        body: String,
        deepLinkUri: String = "tipstars://notifications",
        isFinancialOrSecurity: Boolean = false
    ) {
        ensureChannels(context)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return
        }

        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(deepLinkUri), context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            context,
            notificationId,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(
            context,
            if (isFinancialOrSecurity) CHANNEL_PAYOUTS else CHANNEL_TIPS
        )
            .setSmallIcon(R.drawable.tipstars_logo)
            .setContentTitle(title)
            .setContentText(body)
            .setPriority(
                if (isFinancialOrSecurity) NotificationCompat.PRIORITY_HIGH
                else NotificationCompat.PRIORITY_DEFAULT
            )
            .setContentIntent(pendingIntent)
            .setAutoCancel(true)
            .build()

        NotificationManagerCompat.from(context).notify(notificationId, notification)
    }
}
