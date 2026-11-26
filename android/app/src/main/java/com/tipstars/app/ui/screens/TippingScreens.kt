package com.tipstars.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Error
import androidx.compose.material.icons.filled.Lock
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
import java.util.UUID
import kotlin.math.roundToLong

// 10. Send a Tip Screen
@Composable
fun SendTipScreen(
    creatorUsername: String,
    projectSlug: String?,
    repository: TipstarsRepository,
    sessionState: AppSessionUiState,
    onIntentCreated: (intent: PaymentIntentDto) -> Unit,
    onBack: () -> Unit
) {
    val scope = rememberCoroutineScope()
    val currencies = sessionState.currencies.ifEmpty {
        listOf(
            CurrencyConfigDto(
                code = "NGN",
                name = "Nigerian Naira",
                symbol = "₦",
                minorUnitsPerMajor = 100,
                isInitialDefault = true,
                minTipMinor = 10000,
                maxTipMinor = 500000000,
                presetMinorAmounts = listOf(100000, 250000, 500000, 1000000)
            )
        )
    }

    var selectedCurrency by remember { mutableStateOf(sessionState.defaultCurrency.ifBlank { "NGN" }) }
    val activeCurrencyCfg = currencies.firstOrNull { it.code == selectedCurrency } ?: currencies.first()

    var referenceCurrency by remember { mutableStateOf<String?>(null) }
    var amountInput by remember {
        mutableStateOf(
            ((activeCurrencyCfg.presetMinorAmounts.firstOrNull() ?: 100000L) / activeCurrencyCfg.minorUnitsPerMajor.toDouble()).toInt().toString()
        )
    }
    var selectedProvider by remember { mutableStateOf("simulated_test") }
    var frequency by remember { mutableStateOf("one_time") }
    var isAnonymous by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf("") }
    var supporterCountry by remember { mutableStateOf(sessionState.currentUser?.country ?: "Nigeria") }

    var quote by remember { mutableStateOf<TipQuoteResponseDto?>(null) }
    var quoteError by remember { mutableStateOf<String?>(null) }
    var isSubmitting by remember { mutableStateOf(false) }
    var submitError by remember { mutableStateOf<String?>(null) }
    val idempotencyKey = remember(creatorUsername, selectedCurrency) { "mob-${UUID.randomUUID()}" }

    val amountMinor = remember(amountInput, activeCurrencyCfg) {
        val parsed = amountInput.toDoubleOrNull() ?: 0.0
        (parsed * activeCurrencyCfg.minorUnitsPerMajor).roundToLong()
    }

    LaunchedEffect(selectedCurrency, amountMinor, selectedProvider, referenceCurrency) {
        if (amountMinor <= 0) {
            quote = null
            return@LaunchedEffect
        }
        quoteError = null
        when (val res = repository.getTipQuote(
            creatorUsername = creatorUsername,
            currency = selectedCurrency,
            grossAmountMinor = amountMinor,
            provider = selectedProvider,
            referenceCurrency = referenceCurrency
        )) {
            is RepoResult.Success -> quote = res.data
            is RepoResult.Error -> {
                quote = null
                quoteError = res.message
            }
        }
    }

    Scaffold(
        topBar = { TipstarsTopBar(title = "Send a Tip", canNavigateBack = true, onBack = onBack) }
    ) { padding ->
        Column(
            modifier = Modifier
                .padding(padding)
                .fillMaxSize()
                .background(TipstarsSurface)
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Text(
                text = "Supporting @$creatorUsername" + (if (!projectSlug.isNullOrBlank()) " · Project: $projectSlug" else ""),
                style = MaterialTheme.typography.titleLarge,
                color = TipstarsNavy,
                modifier = Modifier.semantics { heading() }
            )

            Text("Transaction Currency (preserved without silent conversion)", style = MaterialTheme.typography.labelMedium, color = TipstarsTextMuted)
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(currencies, key = { it.code }) { c ->
                    FilterChip(
                        selected = selectedCurrency == c.code,
                        onClick = {
                            selectedCurrency = c.code
                            val defMinor = c.presetMinorAmounts.firstOrNull() ?: c.minTipMinor
                            amountInput = (defMinor / c.minorUnitsPerMajor.toDouble()).toInt().toString()
                        },
                        label = { Text("${c.code} (${c.symbol})") }
                    )
                }
            }

            if (activeCurrencyCfg.presetMinorAmounts.isNotEmpty()) {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(activeCurrencyCfg.presetMinorAmounts) { preset ->
                        val major = (preset / activeCurrencyCfg.minorUnitsPerMajor.toDouble()).toInt()
                        AssistChip(
                            onClick = { amountInput = major.toString() },
                            label = { Text("${activeCurrencyCfg.symbol}$major") }
                        )
                    }
                }
            }

            OutlinedTextField(
                value = amountInput,
                onValueChange = { amountInput = it },
                label = { Text("Amount in ${activeCurrencyCfg.code}") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                modifier = Modifier.fillMaxWidth(),
                singleLine = true
            )

            Text("Preview Equivalent In (optional FX disclosure)", style = MaterialTheme.typography.labelMedium, color = TipstarsTextMuted)
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                item {
                    FilterChip(
                        selected = referenceCurrency == null,
                        onClick = { referenceCurrency = null },
                        label = { Text("Same Currency") }
                    )
                }
                items(currencies.filter { it.code != selectedCurrency }, key = { "ref_${it.code}" }) { c ->
                    FilterChip(
                        selected = referenceCurrency == c.code,
                        onClick = { referenceCurrency = c.code },
                        label = { Text(c.code) }
                    )
                }
            }

            OutlinedTextField(
                value = supporterCountry,
                onValueChange = { supporterCountry = it },
                label = { Text("Your country (for compliance screening)") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true
            )

            Text("Payment Provider", style = MaterialTheme.typography.labelMedium, color = TipstarsTextMuted)
            val providerList = sessionState.providers.ifEmpty {
                listOf(ProviderCapabilityDto("simulated_test", "TIPSTARS Simulated Test Gateway", "TEST", listOf("NGN", "USD", "GBP", "EUR")))
            }
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                providerList.forEach { p ->
                    val enabled = p.id == "simulated_test" || p.liveEnabled
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        RadioButton(
                            selected = selectedProvider == p.id,
                            onClick = { if (enabled) selectedProvider = p.id },
                            enabled = enabled
                        )
                        Column {
                            Text(
                                "${p.displayName} (${p.mode})",
                                style = MaterialTheme.typography.bodyMedium,
                                color = if (enabled) TipstarsTextPrimary else TipstarsTextMuted
                            )
                            if (!enabled) {
                                Text("Live processing locked until keys & approval active", style = MaterialTheme.typography.labelSmall, color = TipstarsTextMuted)
                            }
                        }
                    }
                }
            }

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(selected = frequency == "one_time", onClick = { frequency = "one_time" }, label = { Text("One-Time") })
                FilterChip(selected = frequency == "monthly", onClick = { frequency = "monthly" }, label = { Text("Monthly") })
            }

            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = isAnonymous, onCheckedChange = { isAnonymous = it })
                Text("Send anonymously (hide name publicly)", style = MaterialTheme.typography.bodyMedium)
            }

            OutlinedTextField(
                value = note,
                onValueChange = { note = it.take(400) },
                label = { Text("Optional message for @$creatorUsername") },
                modifier = Modifier.fillMaxWidth(),
                minLines = 2
            )

            // Authoritative Server Fee & Conversion Disclosure Card
            if (quote != null) {
                val b = quote!!.breakdown
                Card(
                    colors = CardDefaults.cardColors(containerColor = TipstarsCard),
                    border = BorderStroke(1.dp, TipstarsBorder)
                ) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("Server-Verified Fee Breakdown", style = MaterialTheme.typography.titleMedium, color = TipstarsNavy)
                        KeyValueRow("Gross Amount", formatMinorAmount(b.grossAmountMinor, b.currency, currencies))
                        KeyValueRow("Processor Fee", formatMinorAmount(b.providerFeeMinor, b.currency, currencies))
                        KeyValueRow("Platform Commission", formatMinorAmount(b.platformCommissionMinor, b.currency, currencies))
                        KeyValueRow("Creator Net", formatMinorAmount(b.creatorNetMinor, b.currency, currencies), boldValue = true)
                        b.conversionPreview?.let { conv ->
                            HorizontalDivider(Modifier.padding(vertical = 4.dp))
                            Text("Explicit Conversion Disclosure", style = MaterialTheme.typography.labelMedium, color = TipstarsGreen)
                            KeyValueRow("Rate", "1 ${conv.chargeCurrency} = ${conv.conversionRate} ${conv.referenceCurrency}")
                            KeyValueRow("Conversion Fee", formatMinorAmount(conv.conversionFeeMinor, conv.chargeCurrency, currencies))
                            KeyValueRow("Est. Equivalent", formatMinorAmount(conv.convertedGrossMinor, conv.referenceCurrency, currencies))
                            KeyValueRow("Final Charge", formatMinorAmount(conv.finalChargeMinor, conv.chargeCurrency, currencies), boldValue = true)
                            Text(conv.disclaimer, style = MaterialTheme.typography.labelSmall, color = TipstarsTextMuted)
                        }
                    }
                }
            } else if (quoteError != null) {
                Text(quoteError!!, color = TipstarsError, style = MaterialTheme.typography.bodyMedium)
            }

            if (submitError != null) {
                Text(submitError!!, color = TipstarsError, style = MaterialTheme.typography.bodyMedium)
            }

            Button(
                onClick = {
                    scope.launch {
                        isSubmitting = true
                        submitError = null
                        val res = repository.createTipIntent(
                            CreateTipIntentRequestDto(
                                creatorUsername = creatorUsername,
                                projectSlug = projectSlug?.ifBlank { null },
                                currency = selectedCurrency,
                                referenceCurrency = referenceCurrency,
                                supporterCountry = supporterCountry.trim().ifBlank { null },
                                grossAmountMinor = amountMinor,
                                provider = selectedProvider,
                                frequency = frequency,
                                isAnonymous = isAnonymous,
                                note = note.trim(),
                                idempotencyKey = idempotencyKey
                            )
                        )
                        isSubmitting = false
                        when (res) {
                            is RepoResult.Success -> onIntentCreated(res.data.intent)
                            is RepoResult.Error -> submitError = res.message
                        }
                    }
                },
                enabled = !isSubmitting && quote != null,
                modifier = Modifier.fillMaxWidth(),
                colors = ButtonDefaults.buttonColors(containerColor = TipstarsGreen)
            ) {
                if (isSubmitting) {
                    CircularProgressIndicator(color = Color.White, modifier = Modifier.size(18.dp))
                } else {
                    Icon(Icons.Default.Lock, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Proceed to Secure Payment")
                }
            }
        }
    }
}

// 11. Payment Status & Server Verification Screen
@Composable
fun PaymentStatusScreen(
    intentId: String,
    txRef: String,
    receiptAccessToken: String?,
    provider: String,
    repository: TipstarsRepository,
    sessionState: AppSessionUiState,
    onDone: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var statusLabel by remember { mutableStateOf("Awaiting provider confirmation") }
    var receipt by remember { mutableStateOf<TipReceiptDto?>(null) }
    var isProcessing by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    fun verifyFromServer() {
        scope.launch {
            isProcessing = true
            errorMessage = null
            when (val res = repository.verifyReceipt(txRef, receiptAccessToken?.ifBlank { null })) {
                is RepoResult.Success -> {
                    receipt = res.data
                    statusLabel = "Verified & Settled (${res.data.status.uppercase()})"
                }
                is RepoResult.Error -> errorMessage = res.message
            }
            isProcessing = false
        }
    }

    Scaffold(
        topBar = { TipstarsTopBar(title = "Payment Status", canNavigateBack = true, onBack = onDone) }
    ) { padding ->
        Column(
            modifier = Modifier
                .padding(padding)
                .fillMaxSize()
                .background(TipstarsSurface)
                .verticalScroll(rememberScrollState())
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            Card(
                colors = CardDefaults.cardColors(containerColor = TipstarsCard),
                border = BorderStroke(1.dp, TipstarsBorder)
            ) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(
                            imageVector = if (receipt != null) Icons.Default.CheckCircle else Icons.Default.Lock,
                            contentDescription = null,
                            tint = if (receipt != null) TipstarsGreen else TipstarsNavy
                        )
                        Text(statusLabel, style = MaterialTheme.typography.titleLarge, color = TipstarsNavy)
                    }
                    KeyValueRow("Transaction Ref", txRef)
                    KeyValueRow("Provider", provider)
                }
            }

            if (provider == "simulated_test" && receipt == null) {
                Text(
                    text = "TEST Environment: trigger server webhook + signature verification + ledger settlement.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = TipstarsTextMuted
                )
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Button(
                        onClick = {
                            scope.launch {
                                isProcessing = true
                                errorMessage = null
                                when (val res = repository.simulateTestPayment(intentId, "succeed")) {
                                    is RepoResult.Success -> {
                                        receipt = res.data.receipt
                                        statusLabel = if (res.data.accepted) "Verified & Settled (TEST)" else "Not Confirmed"
                                    }
                                    is RepoResult.Error -> errorMessage = res.message
                                }
                                isProcessing = false
                            }
                        },
                        enabled = !isProcessing,
                        modifier = Modifier.weight(1f),
                        colors = ButtonDefaults.buttonColors(containerColor = TipstarsGreen)
                    ) {
                        Text("Simulate Success")
                    }
                    OutlinedButton(
                        onClick = {
                            scope.launch {
                                isProcessing = true
                                errorMessage = null
                                when (val res = repository.simulateTestPayment(intentId, "fail", "Simulated issuer decline")) {
                                    is RepoResult.Success -> {
                                        statusLabel = "Payment Failed (Server Verified)"
                                        errorMessage = "Simulated payment failed cleanly without crediting ledger."
                                    }
                                    is RepoResult.Error -> errorMessage = res.message
                                }
                                isProcessing = false
                            }
                        },
                        enabled = !isProcessing,
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Simulate Fail")
                    }
                }
            }

            OutlinedButton(
                onClick = { verifyFromServer() },
                enabled = !isProcessing,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text("Check Server Receipt Status")
            }

            if (isProcessing) LoadingStateBox("Verifying with TIPSTARS backend...")

            if (errorMessage != null) {
                Surface(color = TipstarsErrorBg, shape = RoundedCornerShape(10.dp)) {
                    Row(Modifier.padding(12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Icons.Default.Error, contentDescription = null, tint = TipstarsError)
                        Text(errorMessage!!, color = TipstarsError, style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }

            receipt?.let { r ->
                Card(
                    colors = CardDefaults.cardColors(containerColor = TipstarsSuccessBg),
                    border = BorderStroke(1.dp, Color(0xFFA7F3D0))
                ) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("Official TIPSTARS Receipt", style = MaterialTheme.typography.titleMedium, color = TipstarsGreenDark)
                        KeyValueRow("Receipt #", r.receiptNumber)
                        KeyValueRow("Creator", "@${r.creatorUsername}")
                        KeyValueRow("Original Amount", formatMinorAmount(r.grossAmountMinor, r.currency, sessionState.currencies), boldValue = true)
                        KeyValueRow("Creator Net", formatMinorAmount(r.creatorNetMinor, r.currency, sessionState.currencies))
                        KeyValueRow("Issued", r.issuedAt.take(19))
                    }
                }
            }

            Button(
                onClick = onDone,
                modifier = Modifier.fillMaxWidth(),
                colors = ButtonDefaults.buttonColors(containerColor = TipstarsNavy)
            ) {
                Text("Return to TIPSTARS")
            }
        }
    }
}
