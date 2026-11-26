package com.tipstars.app.ui.navigation

import android.net.Uri

/**
 * All 20 native TIPSTARS Android screen routes.
 */
object Routes {
    const val SPLASH = "splash"                         // 1. Splash
    const val ONBOARDING = "onboarding"                 // 2. Onboarding
    const val REGISTER = "register"                     // 3. Registration
    const val LOGIN = "login"                           // 4. Login
    const val HOME = "home"                             // 5. Home
    const val DISCOVER = "discover"                     // 6. Discover Creators
    const val SEARCH = "search"                         // 7. Search
    const val CREATOR_PROFILE = "creator/{username}"    // 8. Creator Profile
    const val PROJECT_DETAILS = "project/{slug}"        // 9. Project Details
    const val SEND_TIP = "send-tip/{username}?projectSlug={projectSlug}" // 10. Send a Tip
    const val PAYMENT_STATUS = "payment-status/{intentId}?txRef={txRef}&access={access}&provider={provider}" // 11. Payment Status
    const val SUPPORTER_DASHBOARD = "supporter-dashboard" // 12. Supporter Dashboard
    const val CREATOR_DASHBOARD = "creator-dashboard"     // 13. Creator Dashboard
    const val EARNINGS = "earnings"                       // 14. Earnings
    const val WITHDRAWAL_REQUESTS = "withdrawals"         // 15. Withdrawal Requests
    const val TRANSACTION_HISTORY = "transactions"        // 16. Transaction History
    const val NOTIFICATIONS = "notifications"             // 17. Notifications
    const val PROFILE_SETTINGS = "profile-settings"       // 18. Profile Settings
    const val SECURITY_SETTINGS = "security-settings"     // 19. Security Settings
    const val HELP_SUPPORT = "help-support?reportTarget={reportTarget}" // 20. Help & Support

    fun creatorProfile(username: String) = "creator/${Uri.encode(username.removePrefix("@"))}"
    fun projectDetails(slug: String) = "project/${Uri.encode(slug)}"
    fun helpSupport(reportTarget: String? = null): String {
        val clean = reportTarget?.removePrefix("@")?.let { Uri.encode(it) } ?: ""
        return "help-support?reportTarget=$clean"
    }
    fun sendTip(username: String, projectSlug: String? = null): String {
        val cleanUser = Uri.encode(username.removePrefix("@"))
        val slugPart = projectSlug?.let { Uri.encode(it) } ?: ""
        return "send-tip/$cleanUser?projectSlug=$slugPart"
    }
    fun paymentStatus(
        intentId: String,
        txRef: String,
        accessToken: String?,
        provider: String
    ): String {
        return "payment-status/${Uri.encode(intentId)}?txRef=${Uri.encode(txRef)}&access=${Uri.encode(accessToken ?: "")}&provider=${Uri.encode(provider)}"
    }
}

fun resolveDeepLinkRoute(uri: Uri?): String? {
    if (uri == null) return null
    val segments = uri.pathSegments.filter { it.isNotBlank() }
    return when {
        uri.scheme == "tipstars" && uri.host == "creators" && segments.isNotEmpty() -> {
            Routes.creatorProfile(segments[0])
        }
        uri.scheme == "tipstars" && uri.host == "projects" && segments.isNotEmpty() -> {
            Routes.projectDetails(segments[0])
        }
        uri.scheme == "tipstars" && uri.host == "notifications" -> Routes.NOTIFICATIONS
        uri.scheme == "tipstars" && uri.host == "discover" -> Routes.DISCOVER
        uri.scheme == "https" && segments.isNotEmpty() -> {
            val first = segments[0]
            when {
                first.startsWith("@") -> Routes.creatorProfile(first)
                first == "projects" && segments.size >= 2 -> Routes.projectDetails(segments[1])
                first == "discover" -> Routes.DISCOVER
                first == "support" -> Routes.HELP_SUPPORT
                else -> Routes.HOME
            }
        }
        else -> null
    }
}
