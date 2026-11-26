package com.tipstars.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.*
import androidx.navigation.navArgument
import com.tipstars.app.service.TipstarsPushCoordinator
import com.tipstars.app.ui.navigation.Routes
import com.tipstars.app.ui.navigation.resolveDeepLinkRoute
import com.tipstars.app.ui.screens.*
import com.tipstars.app.ui.theme.TipstarsNavy
import com.tipstars.app.ui.theme.TipstarsTheme
import com.tipstars.app.ui.viewmodel.TipstarsSessionViewModel

class MainActivity : FragmentActivity() {

    private var pendingDeepLinkRoute by mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        TipstarsPushCoordinator.ensureChannels(this)
        pendingDeepLinkRoute = resolveDeepLinkRoute(intent?.data)

        val appContainer = (application as TipstarsApp).container

        setContent {
            TipstarsTheme {
                val sessionVm: TipstarsSessionViewModel = viewModel(
                    factory = TipstarsSessionViewModel.Factory(appContainer.repository)
                )
                val sessionState by sessionVm.state.collectAsStateWithLifecycle()
                val navController = rememberNavController()

                LaunchedEffect(pendingDeepLinkRoute, sessionState.isBootstrapping) {
                    val target = pendingDeepLinkRoute
                    if (!sessionState.isBootstrapping && !target.isNullOrBlank()) {
                        navController.navigate(target) {
                            launchSingleTop = true
                        }
                        pendingDeepLinkRoute = null
                    }
                }

                TipstarsRootScaffold(
                    navController = navController,
                    sessionVm = sessionVm,
                    appContainer = appContainer
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        pendingDeepLinkRoute = resolveDeepLinkRoute(intent.data)
    }
}

@Composable
fun TipstarsRootScaffold(
    navController: NavHostController,
    sessionVm: TipstarsSessionViewModel,
    appContainer: com.tipstars.app.di.AppContainer
) {
    val sessionState by sessionVm.state.collectAsStateWithLifecycle()
    val backStackEntry by navController.currentBackStackEntryAsState()
    val currentRoute = backStackEntry?.destination?.route

    val showBottomBar = currentRoute in setOf(
        Routes.HOME,
        Routes.DISCOVER,
        Routes.SEARCH,
        Routes.SUPPORTER_DASHBOARD,
        Routes.CREATOR_DASHBOARD,
        Routes.PROFILE_SETTINGS
    )

    Scaffold(
        bottomBar = {
            if (showBottomBar) {
                NavigationBar(containerColor = TipstarsNavy) {
                    val isCreator = sessionState.currentUser?.accountType == "creator"
                    NavigationBarItem(
                        selected = currentRoute == Routes.HOME,
                        onClick = { navController.navigate(Routes.HOME) { launchSingleTop = true } },
                        icon = { Icon(Icons.Default.Home, contentDescription = "Home") },
                        label = { Text("Home") },
                        colors = NavigationBarItemDefaults.colors(selectedIconColor = TipstarsNavy, unselectedIconColor = androidx.compose.ui.graphics.Color.White, unselectedTextColor = androidx.compose.ui.graphics.Color.White, selectedTextColor = androidx.compose.ui.graphics.Color.White)
                    )
                    NavigationBarItem(
                        selected = currentRoute == Routes.DISCOVER,
                        onClick = { navController.navigate(Routes.DISCOVER) { launchSingleTop = true } },
                        icon = { Icon(Icons.Default.Explore, contentDescription = "Discover") },
                        label = { Text("Discover") },
                        colors = NavigationBarItemDefaults.colors(selectedIconColor = TipstarsNavy, unselectedIconColor = androidx.compose.ui.graphics.Color.White, unselectedTextColor = androidx.compose.ui.graphics.Color.White, selectedTextColor = androidx.compose.ui.graphics.Color.White)
                    )
                    NavigationBarItem(
                        selected = currentRoute == Routes.SEARCH,
                        onClick = { navController.navigate(Routes.SEARCH) { launchSingleTop = true } },
                        icon = { Icon(Icons.Default.Search, contentDescription = "Search") },
                        label = { Text("Search") },
                        colors = NavigationBarItemDefaults.colors(selectedIconColor = TipstarsNavy, unselectedIconColor = androidx.compose.ui.graphics.Color.White, unselectedTextColor = androidx.compose.ui.graphics.Color.White, selectedTextColor = androidx.compose.ui.graphics.Color.White)
                    )
                    NavigationBarItem(
                        selected = currentRoute == Routes.SUPPORTER_DASHBOARD || currentRoute == Routes.CREATOR_DASHBOARD,
                        onClick = {
                            val target = when {
                                sessionState.currentUser == null -> Routes.LOGIN
                                isCreator -> Routes.CREATOR_DASHBOARD
                                else -> Routes.SUPPORTER_DASHBOARD
                            }
                            navController.navigate(target) { launchSingleTop = true }
                        },
                        icon = { Icon(Icons.Default.Dashboard, contentDescription = "Dashboard") },
                        label = { Text(if (isCreator) "Studio" else "Account") },
                        colors = NavigationBarItemDefaults.colors(selectedIconColor = TipstarsNavy, unselectedIconColor = androidx.compose.ui.graphics.Color.White, unselectedTextColor = androidx.compose.ui.graphics.Color.White, selectedTextColor = androidx.compose.ui.graphics.Color.White)
                    )
                }
            }
        }
    ) { innerPadding ->
        NavHost(
            navController = navController,
            startDestination = Routes.SPLASH,
            modifier = Modifier.padding(innerPadding)
        ) {
            // 1. Splash
            composable(Routes.SPLASH) {
                SplashScreen(
                    sessionState = sessionState,
                    onNavigateOnboarding = {
                        navController.navigate(Routes.ONBOARDING) {
                            popUpTo(Routes.SPLASH) { inclusive = true }
                        }
                    },
                    onNavigateHome = {
                        navController.navigate(Routes.HOME) {
                            popUpTo(Routes.SPLASH) { inclusive = true }
                        }
                    },
                    onRetryBootstrap = { sessionVm.refreshBootstrap() }
                )
            }

            // 2. Onboarding
            composable(Routes.ONBOARDING) {
                OnboardingScreen(
                    onFinishOnboarding = {
                        sessionVm.markOnboardingDone()
                        navController.navigate(Routes.HOME) {
                            popUpTo(Routes.ONBOARDING) { inclusive = true }
                        }
                    },
                    onSignIn = { navController.navigate(Routes.LOGIN) }
                )
            }

            // 3. Registration
            composable(Routes.REGISTER) {
                RegisterScreen(
                    repository = appContainer.repository,
                    onRegistered = { user ->
                        sessionVm.onAuthenticated(user)
                        navController.navigate(Routes.HOME) {
                            popUpTo(Routes.REGISTER) { inclusive = true }
                        }
                    },
                    onNavigateLogin = { navController.navigate(Routes.LOGIN) },
                    onBack = { navController.popBackStack() }
                )
            }

            // 4. Login
            composable(Routes.LOGIN) {
                LoginScreen(
                    repository = appContainer.repository,
                    sessionState = sessionState,
                    onLoggedIn = { user ->
                        sessionVm.onAuthenticated(user)
                        val dest = if (user.accountType == "creator") Routes.CREATOR_DASHBOARD else Routes.HOME
                        navController.navigate(dest) {
                            popUpTo(Routes.LOGIN) { inclusive = true }
                        }
                    },
                    onBiometricUnlocked = {
                        sessionVm.markBiometricUnlocked()
                        sessionVm.refreshBootstrap()
                        navController.navigate(Routes.HOME) {
                            popUpTo(Routes.LOGIN) { inclusive = true }
                        }
                    },
                    onNavigateRegister = { navController.navigate(Routes.REGISTER) },
                    onBack = { navController.popBackStack() }
                )
            }

            // 5. Home
            composable(Routes.HOME) {
                HomeScreen(
                    repository = appContainer.repository,
                    sessionState = sessionState,
                    onOpenDiscover = { navController.navigate(Routes.DISCOVER) },
                    onOpenSearch = { navController.navigate(Routes.SEARCH) },
                    onOpenCreator = { username -> navController.navigate(Routes.creatorProfile(username)) },
                    onOpenProject = { slug -> navController.navigate(Routes.projectDetails(slug)) },
                    onOpenLogin = { navController.navigate(Routes.LOGIN) },
                    onOpenRegister = { navController.navigate(Routes.REGISTER) },
                    onOpenNotifications = { navController.navigate(Routes.NOTIFICATIONS) },
                    onOpenSupporterDashboard = { navController.navigate(Routes.SUPPORTER_DASHBOARD) },
                    onOpenCreatorDashboard = { navController.navigate(Routes.CREATOR_DASHBOARD) },
                    onOpenSupport = { navController.navigate(Routes.helpSupport()) }
                )
            }

            // 6. Discover Creators
            composable(Routes.DISCOVER) {
                DiscoverCreatorsScreen(
                    repository = appContainer.repository,
                    sessionState = sessionState,
                    onOpenCreator = { username -> navController.navigate(Routes.creatorProfile(username)) },
                    onOpenSearch = { navController.navigate(Routes.SEARCH) },
                    onBack = { navController.popBackStack() }
                )
            }

            // 7. Search
            composable(Routes.SEARCH) {
                SearchScreen(
                    repository = appContainer.repository,
                    onOpenCreator = { username -> navController.navigate(Routes.creatorProfile(username)) },
                    onOpenProject = { slug -> navController.navigate(Routes.projectDetails(slug)) },
                    onBack = { navController.popBackStack() }
                )
            }

            // 8. Creator Profile
            composable(
                route = Routes.CREATOR_PROFILE,
                arguments = listOf(navArgument("username") { type = NavType.StringType })
            ) { entry ->
                val username = entry.arguments?.getString("username").orEmpty()
                CreatorProfileScreen(
                    username = username,
                    repository = appContainer.repository,
                    sessionState = sessionState,
                    onSendTip = { u -> navController.navigate(Routes.sendTip(u)) },
                    onOpenProject = { slug -> navController.navigate(Routes.projectDetails(slug)) },
                    onReportCreator = { reportedUsername -> navController.navigate(Routes.helpSupport(reportedUsername)) },
                    onBack = { navController.popBackStack() }
                )
            }

            // 9. Project Details
            composable(
                route = Routes.PROJECT_DETAILS,
                arguments = listOf(navArgument("slug") { type = NavType.StringType })
            ) { entry ->
                val slug = entry.arguments?.getString("slug").orEmpty()
                ProjectDetailsScreen(
                    slug = slug,
                    repository = appContainer.repository,
                    onSendTip = { u, pSlug -> navController.navigate(Routes.sendTip(u, pSlug)) },
                    onOpenCreator = { u -> navController.navigate(Routes.creatorProfile(u)) },
                    onBack = { navController.popBackStack() }
                )
            }

            // 10. Send a Tip
            composable(
                route = Routes.SEND_TIP,
                arguments = listOf(
                    navArgument("username") { type = NavType.StringType },
                    navArgument("projectSlug") { type = NavType.StringType; defaultValue = "" }
                )
            ) { entry ->
                val username = entry.arguments?.getString("username").orEmpty()
                val projectSlug = entry.arguments?.getString("projectSlug")?.ifBlank { null }
                SendTipScreen(
                    creatorUsername = username,
                    projectSlug = projectSlug,
                    repository = appContainer.repository,
                    sessionState = sessionState,
                    onIntentCreated = { intent ->
                        navController.navigate(
                            Routes.paymentStatus(
                                intentId = intent.id,
                                txRef = intent.transactionRef,
                                accessToken = intent.receiptAccessToken,
                                provider = intent.provider
                            )
                        )
                    },
                    onBack = { navController.popBackStack() }
                )
            }

            // 11. Payment Status
            composable(
                route = Routes.PAYMENT_STATUS,
                arguments = listOf(
                    navArgument("intentId") { type = NavType.StringType },
                    navArgument("txRef") { type = NavType.StringType; defaultValue = "" },
                    navArgument("access") { type = NavType.StringType; defaultValue = "" },
                    navArgument("provider") { type = NavType.StringType; defaultValue = "simulated_test" }
                )
            ) { entry ->
                PaymentStatusScreen(
                    intentId = entry.arguments?.getString("intentId").orEmpty(),
                    txRef = entry.arguments?.getString("txRef").orEmpty(),
                    receiptAccessToken = entry.arguments?.getString("access"),
                    provider = entry.arguments?.getString("provider").orEmpty(),
                    repository = appContainer.repository,
                    sessionState = sessionState,
                    onDone = {
                        navController.navigate(Routes.HOME) {
                            popUpTo(Routes.HOME) { inclusive = true }
                        }
                    }
                )
            }

            // 12. Supporter Dashboard
            composable(Routes.SUPPORTER_DASHBOARD) {
                SupporterDashboardScreen(
                    repository = appContainer.repository,
                    sessionState = sessionState,
                    onOpenCreator = { u -> navController.navigate(Routes.creatorProfile(u)) },
                    onOpenTransactions = { navController.navigate(Routes.TRANSACTION_HISTORY) },
                    onOpenNotifications = { navController.navigate(Routes.NOTIFICATIONS) },
                    onOpenSettings = { navController.navigate(Routes.PROFILE_SETTINGS) },
                    onBack = { navController.popBackStack() }
                )
            }

            // 13. Creator Dashboard
            composable(Routes.CREATOR_DASHBOARD) {
                CreatorDashboardScreen(
                    repository = appContainer.repository,
                    sessionState = sessionState,
                    onOpenEarnings = { navController.navigate(Routes.EARNINGS) },
                    onOpenWithdrawals = { navController.navigate(Routes.WITHDRAWAL_REQUESTS) },
                    onOpenTransactions = { navController.navigate(Routes.TRANSACTION_HISTORY) },
                    onOpenNotifications = { navController.navigate(Routes.NOTIFICATIONS) },
                    onOpenSettings = { navController.navigate(Routes.PROFILE_SETTINGS) },
                    onBack = { navController.popBackStack() }
                )
            }

            // 14. Earnings
            composable(Routes.EARNINGS) {
                EarningsScreen(
                    repository = appContainer.repository,
                    sessionState = sessionState,
                    onOpenWithdrawals = { navController.navigate(Routes.WITHDRAWAL_REQUESTS) },
                    onBack = { navController.popBackStack() }
                )
            }

            // 15. Withdrawal Requests
            composable(Routes.WITHDRAWAL_REQUESTS) {
                WithdrawalRequestsScreen(
                    repository = appContainer.repository,
                    sessionState = sessionState,
                    onBack = { navController.popBackStack() }
                )
            }

            // 16. Transaction History
            composable(Routes.TRANSACTION_HISTORY) {
                TransactionHistoryScreen(
                    repository = appContainer.repository,
                    sessionState = sessionState,
                    onBack = { navController.popBackStack() }
                )
            }

            // 17. Notifications
            composable(Routes.NOTIFICATIONS) {
                NotificationsScreen(
                    repository = appContainer.repository,
                    sessionState = sessionState,
                    onBack = { navController.popBackStack() }
                )
            }

            // 18. Profile Settings
            composable(Routes.PROFILE_SETTINGS) {
                ProfileSettingsScreen(
                    repository = appContainer.repository,
                    sessionState = sessionState,
                    onUserUpdated = { sessionVm.updateUser(it) },
                    onOpenSecurity = { navController.navigate(Routes.SECURITY_SETTINGS) },
                    onLogout = {
                        sessionVm.logout {
                            navController.navigate(Routes.HOME) {
                                popUpTo(Routes.HOME) { inclusive = true }
                            }
                        }
                    },
                    onBack = { navController.popBackStack() }
                )
            }

            // 19. Security Settings
            composable(Routes.SECURITY_SETTINGS) {
                SecuritySettingsScreen(
                    repository = appContainer.repository,
                    sessionState = sessionState,
                    onToggleBiometric = { sessionVm.setBiometricEnabled(it) },
                    onUserUpdated = { sessionVm.updateUser(it) },
                    onBack = { navController.popBackStack() }
                )
            }

            // 20. Help & Support
            composable(
                route = Routes.HELP_SUPPORT,
                arguments = listOf(navArgument("reportTarget") { type = NavType.StringType; defaultValue = "" })
            ) { entry ->
                val reportTarget = entry.arguments?.getString("reportTarget")?.ifBlank { null }
                HelpSupportScreen(
                    repository = appContainer.repository,
                    sessionState = sessionState,
                    initialReportCreator = reportTarget,
                    onBack = { navController.popBackStack() }
                )
            }
        }
    }
}
