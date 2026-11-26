package com.tipstars.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.tipstars.app.data.remote.*
import com.tipstars.app.data.repository.RepoResult
import com.tipstars.app.data.repository.TipstarsRepository
import com.tipstars.app.ui.components.*
import com.tipstars.app.ui.theme.*
import com.tipstars.app.ui.viewmodel.AppSessionUiState
import kotlinx.coroutines.launch
import kotlin.math.roundToLong

// 12. Supporter Dashboard Screen
@Composable
fun SupporterDashboardScreen(
    repository: TipstarsRepository,
    sessionState: AppSessionUiState,
    onOpenCreator: (String) -> Unit,
    onOpenTransactions: () -> Unit,
    onOpenNotifications: () -> Unit,
    onOpenSettings: () -> Unit,
    onBack: () -> Unit
) {
    var data by remember { mutableStateOf<SupporterDashboardResponseDto?>(null) }
    var isOffline by remember { mutableStateOf(false) }
    var isLoading by remember { mutableStateOf(true) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var reloadKey by remember { mutableIntStateOf(0) }

    LaunchedEffect(reloadKey) {
        isLoading = true
        errorMessage = null
        when (val res = repository.getSupporterDashboard()) {
            is RepoResult.Success -> {
                data = res.data
                isOffline = res.fromOfflineCache
            }
            is RepoResult.Error -> errorMessage = res.message
        }
        isLoading = false
    }

    Scaffold(
        topBar = {
            TipstarsTopBar(
                title = "Supporter Dashboard",
                canNavigateBack = true,
                onBack = onBack,
                actions = {
                    IconButton(onClick = onOpenNotifications) {
                        Icon(Icons.Default.Notifications, contentDescription = "Notifications")
                    }
                    IconButton(onClick = onOpenSettings) {
                        Icon(Icons.Default.Settings, contentDescription = "Settings")
                    }
                }
            )
        }
    ) { padding ->
        if (isLoading) {
            Box(Modifier.padding(padding)) { LoadingStateBox() }
        } else if (errorMessage != null || data == null) {
            Box(Modifier.padding(padding).padding(16.dp)) {
                ErrorRetryCard(errorMessage ?: "Unable to load supporter dashboard") { reloadKey++ }
            }
        } else {
            val d = data!!
            LazyColumn(
                modifier = Modifier
                    .padding(padding)
                    .fillMaxSize()
                    .background(TipstarsSurface),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                if (isOffline) item { OfflineBanner() }

                item {
                    Card(
                        colors = CardDefaults.cardColors(containerColor = TipstarsNavy)
                    ) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("Support Overview", style = MaterialTheme.typography.titleLarge, color = Color.White)
                            Text(
                                "Tips Sent: ${d.overview.totalTipsSent} · Creators Supported: ${d.overview.uniqueCreatorsSupported} · Saved: ${d.overview.savedCreatorsCount}",
                                style = MaterialTheme.typography.bodyMedium,
                                color = Color(0xFFCBD5E1)
                            )
                            d.overview.totalsByCurrency.forEach { tot ->
                                Text(
                                    formatMinorAmount(tot.grossMinor, tot.currency, sessionState.currencies),
                                    style = MaterialTheme.typography.titleMedium,
                                    color = TipstarsLime
                                )
                            }
                        }
                    }
                }

                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Button(
                            onClick = onOpenTransactions,
                            modifier = Modifier.weight(1f),
                            colors = ButtonDefaults.buttonColors(containerColor = TipstarsGreen)
                        ) { Text("Tip & Receipt History") }
                        OutlinedButton(
                            onClick = onOpenSettings,
                            modifier = Modifier.weight(1f)
                        ) { Text("Account Settings") }
                    }
                }

                if (d.supportedCreators.isNotEmpty()) {
                    item { Text("Supported Creators", style = MaterialTheme.typography.titleLarge, color = TipstarsNavy) }
                    items(d.supportedCreators, key = { it.creator.username }) { item ->
                        Card(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { onOpenCreator(item.creator.username) },
                            colors = CardDefaults.cardColors(containerColor = TipstarsCard),
                            border = BorderStroke(1.dp, TipstarsBorder)
                        ) {
                            Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                AvatarImage(item.creator.avatarUrl, item.creator.displayName, 44)
                                Column(Modifier.weight(1f)) {
                                    Text(item.creator.displayName, style = MaterialTheme.typography.titleMedium)
                                    Text("${item.tipCount} tip(s)", style = MaterialTheme.typography.labelMedium, color = TipstarsTextMuted)
                                }
                            }
                        }
                    }
                }

                if (d.savedCreators.isNotEmpty()) {
                    item { Text("Saved Creators", style = MaterialTheme.typography.titleLarge, color = TipstarsNavy) }
                    items(d.savedCreators, key = { "saved_${it.creator.username}" }) { saved ->
                        ListItem(
                            modifier = Modifier
                                .background(TipstarsCard)
                                .clickable { onOpenCreator(saved.creator.username) },
                            leadingContent = { AvatarImage(saved.creator.avatarUrl, saved.creator.displayName, 40) },
                            headlineContent = { Text(saved.creator.displayName) },
                            supportingContent = { Text("@${saved.creator.username}") }
                        )
                    }
                }
            }
        }
    }
}

// 13. Creator Dashboard Screen
@Composable
fun CreatorDashboardScreen(
    repository: TipstarsRepository,
    sessionState: AppSessionUiState,
    onOpenEarnings: () -> Unit,
    onOpenWithdrawals: () -> Unit,
    onOpenTransactions: () -> Unit,
    onOpenNotifications: () -> Unit,
    onOpenSettings: () -> Unit,
    onBack: () -> Unit
) {
    var data by remember { mutableStateOf<CreatorDashboardResponseDto?>(null) }
    var isLoading by remember { mutableStateOf(true) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var reloadKey by remember { mutableIntStateOf(0) }

    LaunchedEffect(reloadKey) {
        isLoading = true
        errorMessage = null
        when (val res = repository.getCreatorDashboard()) {
            is RepoResult.Success -> data = res.data
            is RepoResult.Error -> errorMessage = res.message
        }
        isLoading = false
    }

    Scaffold(
        topBar = {
            TipstarsTopBar(
                title = "Creator Dashboard",
                canNavigateBack = true,
                onBack = onBack,
                actions = {
                    IconButton(onClick = onOpenNotifications) {
                        Icon(Icons.Default.Notifications, contentDescription = "Notifications")
                    }
                    IconButton(onClick = onOpenSettings) {
                        Icon(Icons.Default.Settings, contentDescription = "Settings")
                    }
                }
            )
        }
    ) { padding ->
        if (isLoading) {
            Box(Modifier.padding(padding)) { LoadingStateBox() }
        } else if (errorMessage != null || data == null) {
            Box(Modifier.padding(padding).padding(16.dp)) {
                ErrorRetryCard(errorMessage ?: "Creator dashboard unavailable") { reloadKey++ }
            }
        } else {
            val d = data!!
            LazyColumn(
                modifier = Modifier
                    .padding(padding)
                    .fillMaxSize()
                    .background(TipstarsSurface),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                item {
                    Card(colors = CardDefaults.cardColors(containerColor = TipstarsNavy)) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(d.creator.displayName, style = MaterialTheme.typography.headlineMedium, color = Color.White)
                            Text(
                                "@${d.creator.username} · ${d.overview.totalTipsCount} Tips · ${d.overview.publishedProjectsCount} Projects",
                                style = MaterialTheme.typography.bodyMedium,
                                color = Color(0xFFCBD5E1)
                            )
                            d.balances.forEach { bal ->
                                Text(
                                    "Available: ${formatMinorAmount(bal.availableMinor, bal.currency, sessionState.currencies)}",
                                    style = MaterialTheme.typography.titleMedium,
                                    color = TipstarsLime
                                )
                            }
                        }
                    }
                }

                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = onOpenEarnings,
                            modifier = Modifier.weight(1f),
                            colors = ButtonDefaults.buttonColors(containerColor = TipstarsGreen)
                        ) { Text("Earnings") }
                        Button(
                            onClick = onOpenWithdrawals,
                            modifier = Modifier.weight(1f),
                            colors = ButtonDefaults.buttonColors(containerColor = TipstarsNavy)
                        ) { Text("Withdrawals") }
                    }
                }

                item {
                    OutlinedButton(onClick = onOpenTransactions, modifier = Modifier.fillMaxWidth()) {
                        Text("View Full Tip History")
                    }
                }

                item {
                    Text("Recent Supporter Activity", style = MaterialTheme.typography.titleLarge, color = TipstarsNavy)
                }
                if (d.supporterActivity.isEmpty()) {
                    item { Text("No tips recorded yet.", color = TipstarsTextMuted) }
                } else {
                    items(d.supporterActivity, key = { it.id }) { act ->
                        Card(
                            colors = CardDefaults.cardColors(containerColor = TipstarsCard),
                            border = BorderStroke(1.dp, TipstarsBorder)
                        ) {
                            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                    Text(act.supporterName, style = MaterialTheme.typography.titleMedium)
                                    Text(
                                        formatMinorAmount(act.creatorNetMinor, act.currency, sessionState.currencies),
                                        style = MaterialTheme.typography.titleMedium,
                                        color = TipstarsGreen
                                    )
                                }
                                if (act.note.isNotBlank()) {
                                    Text(act.note, style = MaterialTheme.typography.bodyMedium, color = TipstarsTextMuted)
                                }
                                Text("${act.transactionRef} · ${act.status}", style = MaterialTheme.typography.labelSmall, color = TipstarsTextMuted)
                            }
                        }
                    }
                }
            }
        }
    }
}

// 14. Earnings Screen (Strict server balance authority; zero client-side balance computation)
@Composable
fun EarningsScreen(
    repository: TipstarsRepository,
    sessionState: AppSessionUiState,
    onOpenWithdrawals: () -> Unit,
    onBack: () -> Unit
) {
    var dashboard by remember { mutableStateOf<CreatorDashboardResponseDto?>(null) }
    var isLoading by remember { mutableStateOf(true) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var reloadKey by remember { mutableIntStateOf(0) }

    LaunchedEffect(reloadKey) {
        isLoading = true
        errorMessage = null
        when (val res = repository.getCreatorDashboard()) {
            is RepoResult.Success -> dashboard = res.data
            is RepoResult.Error -> errorMessage = res.message
        }
        isLoading = false
    }

    Scaffold(
        topBar = { TipstarsTopBar(title = "Earnings & Balances", canNavigateBack = true, onBack = onBack) }
    ) { padding ->
        if (isLoading) {
            Box(Modifier.padding(padding)) { LoadingStateBox("Fetching live ledger balances...") }
        } else if (errorMessage != null || dashboard == null) {
            Box(Modifier.padding(padding).padding(16.dp)) {
                ErrorRetryCard(errorMessage ?: "Unable to fetch creator earnings") { reloadKey++ }
            }
        } else {
            val earnings = dashboard!!.earningsByCurrency
            LazyColumn(
                modifier = Modifier
                    .padding(padding)
                    .fillMaxSize()
                    .background(TipstarsSurface),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                item {
                    Text(
                        "Authoritative Ledger Balances by Currency",
                        style = MaterialTheme.typography.titleLarge,
                        color = TipstarsNavy,
                        modifier = Modifier.semantics { heading() }
                    )
                }

                if (earnings.isEmpty()) {
                    item {
                        Card(colors = CardDefaults.cardColors(containerColor = TipstarsCard)) {
                            Text("No currency earnings recorded yet.", modifier = Modifier.padding(16.dp), color = TipstarsTextMuted)
                        }
                    }
                } else {
                    items(earnings, key = { it.currency }) { e ->
                        Card(
                            colors = CardDefaults.cardColors(containerColor = TipstarsCard),
                            border = BorderStroke(1.dp, TipstarsBorder)
                        ) {
                            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(e.currency, style = MaterialTheme.typography.headlineMedium, color = TipstarsNavy)
                                KeyValueRow("Available for Withdrawal", formatMinorAmount(e.availableMinor, e.currency, sessionState.currencies), boldValue = true)
                                KeyValueRow("Pending Clearance", formatMinorAmount(e.pendingMinor, e.currency, sessionState.currencies))
                                KeyValueRow("Reserved / In Payout", formatMinorAmount(e.reservedMinor, e.currency, sessionState.currencies))
                                KeyValueRow("Withdrawn to Date", formatMinorAmount(e.withdrawnMinor, e.currency, sessionState.currencies))
                                HorizontalDivider(Modifier.padding(vertical = 4.dp))
                                KeyValueRow("Gross Tips", formatMinorAmount(e.grossMinor, e.currency, sessionState.currencies))
                                KeyValueRow("Fees & Commission", formatMinorAmount(e.feesAndCommissionMinor, e.currency, sessionState.currencies))
                                KeyValueRow("Net Creator Earnings", formatMinorAmount(e.netMinor, e.currency, sessionState.currencies))
                            }
                        }
                    }
                }

                item {
                    Button(
                        onClick = onOpenWithdrawals,
                        modifier = Modifier.fillMaxWidth(),
                        colors = ButtonDefaults.buttonColors(containerColor = TipstarsGreen)
                    ) {
                        Text("Manage Payout Accounts & Withdrawals")
                    }
                }
            }
        }
    }
}

// 15. Withdrawal Requests Screen
@Composable
fun WithdrawalRequestsScreen(
    repository: TipstarsRepository,
    sessionState: AppSessionUiState,
    onBack: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var dashboard by remember { mutableStateOf<CreatorDashboardResponseDto?>(null) }
    var isLoading by remember { mutableStateOf(true) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var actionFeedback by remember { mutableStateOf<String?>(null) }
    var reloadKey by remember { mutableIntStateOf(0) }

    var bankName by remember { mutableStateOf("") }
    var accountNumber by remember { mutableStateOf("") }
    var accountCurrency by remember { mutableStateOf("NGN") }
    var withdrawAmountInput by remember { mutableStateOf("") }
    var selectedAccountId by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(reloadKey) {
        isLoading = true
        errorMessage = null
        when (val res = repository.getCreatorDashboard()) {
            is RepoResult.Success -> {
                dashboard = res.data
                if (selectedAccountId == null) {
                    selectedAccountId = res.data.payoutAccounts.firstOrNull { it.verificationStatus == "verified" }?.id
                }
            }
            is RepoResult.Error -> errorMessage = res.message
        }
        isLoading = false
    }

    Scaffold(
        topBar = { TipstarsTopBar(title = "Withdrawal Requests", canNavigateBack = true, onBack = onBack) }
    ) { padding ->
        if (isLoading) {
            Box(Modifier.padding(padding)) { LoadingStateBox() }
        } else if (errorMessage != null || dashboard == null) {
            Box(Modifier.padding(padding).padding(16.dp)) {
                ErrorRetryCard(errorMessage ?: "Unable to load withdrawals") { reloadKey++ }
            }
        } else {
            val d = dashboard!!
            val verifiedAccounts = d.payoutAccounts.filter { it.verificationStatus == "verified" }
            LazyColumn(
                modifier = Modifier
                    .padding(padding)
                    .fillMaxSize()
                    .background(TipstarsSurface),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                actionFeedback?.let { msg ->
                    item {
                        Surface(color = TipstarsSuccessBg, shape = RoundedCornerShape(10.dp)) {
                            Text(msg, modifier = Modifier.padding(12.dp), color = TipstarsGreenDark)
                        }
                    }
                }

                // Request withdrawal card
                item {
                    Card(colors = CardDefaults.cardColors(containerColor = TipstarsCard), border = BorderStroke(1.dp, TipstarsBorder)) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text("Request Payout from Available Balance", style = MaterialTheme.typography.titleMedium, color = TipstarsNavy)
                            if (verifiedAccounts.isEmpty()) {
                                Text("Register and verify a payout account below before requesting withdrawals.", color = TipstarsTextMuted)
                            } else {
                                verifiedAccounts.forEach { acc ->
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        RadioButton(selected = selectedAccountId == acc.id, onClick = { selectedAccountId = acc.id })
                                        Text("${acc.bankName} (${acc.accountNumberMasked}) · ${acc.currency}")
                                    }
                                }
                                val chosenAcc = verifiedAccounts.firstOrNull { it.id == selectedAccountId }
                                OutlinedTextField(
                                    value = withdrawAmountInput,
                                    onValueChange = { withdrawAmountInput = it },
                                    label = { Text("Amount in ${chosenAcc?.currency ?: "NGN"}") },
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                    modifier = Modifier.fillMaxWidth(),
                                    singleLine = true
                                )
                                Button(
                                    onClick = {
                                        val acc = chosenAcc ?: return@Button
                                        val major = withdrawAmountInput.toDoubleOrNull() ?: 0.0
                                        val currencyMultiplier = sessionState.currencies
                                            .firstOrNull { it.code.equals(acc.currency, ignoreCase = true) }
                                            ?.minorUnitsPerMajor
                                            ?.coerceAtLeast(1)
                                            ?: 100
                                        val minor = (major * currencyMultiplier).roundToLong()
                                        scope.launch {
                                            when (val res = repository.requestWithdrawal(
                                                CreateWithdrawalRequestDto(
                                                    ownerType = "creator",
                                                    payoutAccountId = acc.id,
                                                    currency = acc.currency,
                                                    amountMinor = minor
                                                )
                                            )) {
                                                is RepoResult.Success -> {
                                                    actionFeedback = "Withdrawal ${res.data.payoutRef} submitted (${res.data.status})."
                                                    withdrawAmountInput = ""
                                                    reloadKey++
                                                }
                                                is RepoResult.Error -> actionFeedback = res.message
                                            }
                                        }
                                    },
                                    enabled = chosenAcc != null && (withdrawAmountInput.toDoubleOrNull() ?: 0.0) > 0,
                                    modifier = Modifier.fillMaxWidth(),
                                    colors = ButtonDefaults.buttonColors(containerColor = TipstarsGreen)
                                ) {
                                    Text("Submit Withdrawal Request")
                                }
                            }
                        }
                    }
                }

                // Register payout account
                item {
                    Card(colors = CardDefaults.cardColors(containerColor = TipstarsCard), border = BorderStroke(1.dp, TipstarsBorder)) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("Register Payout Account", style = MaterialTheme.typography.titleMedium, color = TipstarsNavy)
                            OutlinedTextField(value = accountCurrency, onValueChange = { accountCurrency = it.uppercase().take(3) }, label = { Text("Currency (e.g. NGN, USD, GBP)") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                            OutlinedTextField(value = bankName, onValueChange = { bankName = it }, label = { Text("Bank name") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                            OutlinedTextField(value = accountNumber, onValueChange = { accountNumber = it }, label = { Text("Account / IBAN number") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                            OutlinedButton(
                                onClick = {
                                    scope.launch {
                                        when (val res = repository.registerPayoutAccount(
                                            CreatePayoutAccountRequestDto(
                                                currency = accountCurrency,
                                                country = sessionState.currentUser?.country ?: "Nigeria",
                                                bankName = bankName.trim(),
                                                accountHolderName = sessionState.currentUser?.fullName ?: "Creator",
                                                accountNumber = accountNumber.trim()
                                            )
                                        )) {
                                            is RepoResult.Success -> {
                                                actionFeedback = "Registered ${res.data.accountNumberMasked}"
                                                bankName = ""
                                                accountNumber = ""
                                                reloadKey++
                                            }
                                            is RepoResult.Error -> actionFeedback = res.message
                                        }
                                    }
                                },
                                enabled = bankName.isNotBlank() && accountNumber.length >= 6,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text("Add Test Payout Account")
                            }
                            d.payoutAccounts.filter { it.verificationStatus != "verified" && it.isTest }.forEach { pending ->
                                TextButton(onClick = {
                                    scope.launch {
                                        if (repository.verifyTestPayoutAccount(pending.id) is RepoResult.Success) {
                                            actionFeedback = "Verified ${pending.accountNumberMasked}"
                                            reloadKey++
                                        }
                                    }
                                }) {
                                    Text("Verify Test Account ${pending.bankName} (${pending.accountNumberMasked})")
                                }
                            }
                        }
                    }
                }

                item { Text("Payout History", style = MaterialTheme.typography.titleLarge, color = TipstarsNavy) }
                items(d.withdrawals, key = { it.id }) { w ->
                    Card(colors = CardDefaults.cardColors(containerColor = TipstarsCard), border = BorderStroke(1.dp, TipstarsBorder)) {
                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            KeyValueRow(w.payoutRef, formatMinorAmount(w.amountMinor, w.currency, sessionState.currencies), boldValue = true)
                            Text("${w.bankName} (${w.payoutAccountMasked}) · Status: ${w.status}", style = MaterialTheme.typography.bodyMedium, color = TipstarsTextMuted)
                        }
                    }
                }
            }
        }
    }
}

// 16. Transaction History Screen
@Composable
fun TransactionHistoryScreen(
    repository: TipstarsRepository,
    sessionState: AppSessionUiState,
    onBack: () -> Unit
) {
    val isCreator = sessionState.currentUser?.accountType == "creator"
    var supporterData by remember { mutableStateOf<SupporterDashboardResponseDto?>(null) }
    var creatorData by remember { mutableStateOf<CreatorDashboardResponseDto?>(null) }
    var isLoading by remember { mutableStateOf(true) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var reloadKey by remember { mutableIntStateOf(0) }

    LaunchedEffect(reloadKey, isCreator) {
        isLoading = true
        errorMessage = null
        if (isCreator) {
            when (val res = repository.getCreatorDashboard()) {
                is RepoResult.Success -> creatorData = res.data
                is RepoResult.Error -> errorMessage = res.message
            }
        } else {
            when (val res = repository.getSupporterDashboard()) {
                is RepoResult.Success -> supporterData = res.data
                is RepoResult.Error -> errorMessage = res.message
            }
        }
        isLoading = false
    }

    val itemsList = remember(supporterData, creatorData) {
        if (isCreator) creatorData?.tipHistory.orEmpty() else supporterData?.myTips.orEmpty()
    }

    Scaffold(
        topBar = { TipstarsTopBar(title = "Transaction History", canNavigateBack = true, onBack = onBack) }
    ) { padding ->
        if (isLoading) {
            Box(Modifier.padding(padding)) { LoadingStateBox() }
        } else if (errorMessage != null) {
            Box(Modifier.padding(padding).padding(16.dp)) {
                ErrorRetryCard(errorMessage!!) { reloadKey++ }
            }
        } else {
            LazyColumn(
                modifier = Modifier
                    .padding(padding)
                    .fillMaxSize()
                    .background(TipstarsSurface),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                if (itemsList.isEmpty()) {
                    item { Text("No transactions found yet.", color = TipstarsTextMuted) }
                } else {
                    items(itemsList, key = { it.id }) { tx ->
                        Card(
                            colors = CardDefaults.cardColors(containerColor = TipstarsCard),
                            border = BorderStroke(1.dp, TipstarsBorder)
                        ) {
                            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                KeyValueRow(tx.transactionRef, formatMinorAmount(tx.grossAmountMinor, tx.currency, sessionState.currencies), boldValue = true)
                                Text(
                                    "@${tx.creatorUsername} · ${tx.status.uppercase()} · ${tx.provider}",
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = TipstarsTextMuted
                                )
                                if (!tx.displayCurrency.isNullOrBlank() && tx.displayCurrency != tx.currency) {
                                    Text("Preview currency: ${tx.displayCurrency} (settled in original ${tx.currency})", style = MaterialTheme.typography.labelSmall, color = TipstarsGreen)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
