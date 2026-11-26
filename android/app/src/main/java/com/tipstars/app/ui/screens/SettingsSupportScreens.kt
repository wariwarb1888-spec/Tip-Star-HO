package com.tipstars.app.ui.screens

import android.net.Uri
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.tipstars.app.data.remote.*
import com.tipstars.app.data.repository.RepoResult
import com.tipstars.app.data.repository.TipstarsRepository
import com.tipstars.app.ui.components.*
import com.tipstars.app.ui.theme.*
import com.tipstars.app.ui.viewmodel.AppSessionUiState
import kotlinx.coroutines.launch

// 17. Notifications Screen
@Composable
fun NotificationsScreen(
    repository: TipstarsRepository,
    sessionState: AppSessionUiState,
    onBack: () -> Unit
) {
    val scope = rememberCoroutineScope()
    val isCreator = sessionState.currentUser?.accountType == "creator"
    var itemsList by remember { mutableStateOf<List<UserNotificationDto>>(emptyList()) }
    var isOffline by remember { mutableStateOf(false) }
    var isLoading by remember { mutableStateOf(true) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var reloadKey by remember { mutableIntStateOf(0) }

    LaunchedEffect(reloadKey, sessionState.currentUser?.id) {
        if (sessionState.currentUser == null) {
            isLoading = false
            return@LaunchedEffect
        }
        isLoading = true
        errorMessage = null
        if (isCreator) {
            when (val res = repository.getCreatorDashboard()) {
                is RepoResult.Success -> itemsList = res.data.notifications
                is RepoResult.Error -> {
                    val cached = repository.getCachedNotifications()
                    if (cached.isNotEmpty()) {
                        itemsList = cached
                        isOffline = true
                    } else {
                        errorMessage = res.message
                    }
                }
            }
        } else {
            when (val res = repository.getSupporterDashboard()) {
                is RepoResult.Success -> {
                    itemsList = res.data.notifications
                    isOffline = res.fromOfflineCache
                }
                is RepoResult.Error -> errorMessage = res.message
            }
        }
        isLoading = false
    }

    Scaffold(
        topBar = { TipstarsTopBar(title = "Notifications", canNavigateBack = true, onBack = onBack) }
    ) { padding ->
        if (sessionState.currentUser == null) {
            Box(Modifier.padding(padding).padding(20.dp)) {
                Text("Sign in to view your TIPSTARS notifications.", color = TipstarsTextMuted)
            }
        } else if (isLoading) {
            Box(Modifier.padding(padding)) { LoadingStateBox() }
        } else if (errorMessage != null) {
            Box(Modifier.padding(padding).padding(16.dp)) { ErrorRetryCard(errorMessage!!) { reloadKey++ } }
        } else {
            LazyColumn(
                modifier = Modifier
                    .padding(padding)
                    .fillMaxSize()
                    .background(TipstarsSurface),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                if (isOffline) item { OfflineBanner() }
                if (itemsList.isEmpty()) {
                    item { Text("You are all caught up.", color = TipstarsTextMuted) }
                } else {
                    items(itemsList, key = { it.id }) { n ->
                        Card(
                            colors = CardDefaults.cardColors(containerColor = if (n.isRead) TipstarsCard else TipstarsSuccessBg),
                            border = BorderStroke(1.dp, TipstarsBorder)
                        ) {
                            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(n.title, style = MaterialTheme.typography.titleMedium, color = TipstarsNavy)
                                Text(n.message, style = MaterialTheme.typography.bodyMedium)
                                if (!n.isRead) {
                                    TextButton(onClick = {
                                        scope.launch {
                                            if (repository.markNotificationRead(n.id, isCreator) is RepoResult.Success) {
                                                reloadKey++
                                            }
                                        }
                                    }) { Text("Mark as read") }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

// 18. Profile Settings Screen (with native Image Upload)
@Composable
fun ProfileSettingsScreen(
    repository: TipstarsRepository,
    sessionState: AppSessionUiState,
    onUserUpdated: (UserDto) -> Unit,
    onOpenSecurity: () -> Unit,
    onLogout: () -> Unit,
    onBack: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val user = sessionState.currentUser

    var fullName by remember(user?.id) { mutableStateOf(user?.fullName ?: "") }
    var country by remember(user?.id) { mutableStateOf(user?.country ?: "Nigeria") }
    var bio by remember { mutableStateOf("") }
    var avatarUrl by remember { mutableStateOf<String?>(null) }
    var statusMessage by remember { mutableStateOf<String?>(null) }
    var isSaving by remember { mutableStateOf(false) }

    val imagePickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.GetContent()
    ) { uri: Uri? ->
        if (uri != null) {
            scope.launch {
                val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                if (bytes != null && bytes.isNotEmpty()) {
                    val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
                    when (val uploadRes = repository.uploadImageBase64(b64)) {
                        is RepoResult.Success -> {
                            avatarUrl = uploadRes.data.url
                            statusMessage = "Photo uploaded (${uploadRes.data.mimeType}). Save profile to apply."
                        }
                        is RepoResult.Error -> statusMessage = uploadRes.message
                    }
                }
            }
        }
    }

    Scaffold(
        topBar = { TipstarsTopBar(title = "Profile Settings", canNavigateBack = true, onBack = onBack) }
    ) { padding ->
        if (user == null) {
            Box(Modifier.padding(padding).padding(20.dp)) {
                Text("Please log in to manage profile settings.", color = TipstarsTextMuted)
            }
        } else {
            Column(
                modifier = Modifier
                    .padding(padding)
                    .fillMaxSize()
                    .background(TipstarsSurface)
                    .verticalScroll(rememberScrollState())
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    AvatarImage(avatarUrl, fullName.ifBlank { user.fullName }, sizeDp = 64)
                    Column {
                        Text("@${user.username}", style = MaterialTheme.typography.titleMedium, color = TipstarsNavy)
                        Text(user.email, style = MaterialTheme.typography.bodyMedium, color = TipstarsTextMuted)
                        OutlinedButton(onClick = { imagePickerLauncher.launch("image/*") }) {
                            Icon(Icons.Default.PhotoCamera, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Upload Photo")
                        }
                    }
                }

                OutlinedTextField(value = fullName, onValueChange = { fullName = it }, label = { Text("Full name") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                OutlinedTextField(value = country, onValueChange = { country = it }, label = { Text("Country") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                if (user.accountType == "creator") {
                    OutlinedTextField(value = bio, onValueChange = { bio = it }, label = { Text("Creator biography (optional update)") }, modifier = Modifier.fillMaxWidth(), minLines = 2)
                }

                statusMessage?.let { Text(it, color = TipstarsGreenDark, style = MaterialTheme.typography.bodyMedium) }

                Button(
                    onClick = {
                        scope.launch {
                            isSaving = true
                            val res = repository.updateProfile(
                                UpdateProfileRequestDto(
                                    fullName = fullName.trim(),
                                    country = country.trim(),
                                    bio = bio.trim().takeIf { it.length >= 10 },
                                    avatarUrl = avatarUrl
                                )
                            )
                            isSaving = false
                            when (res) {
                                is RepoResult.Success -> {
                                    res.data.user?.let(onUserUpdated)
                                    statusMessage = "Profile settings saved."
                                }
                                is RepoResult.Error -> statusMessage = res.message
                            }
                        }
                    },
                    enabled = !isSaving && fullName.trim().length >= 2,
                    modifier = Modifier.fillMaxWidth(),
                    colors = ButtonDefaults.buttonColors(containerColor = TipstarsGreen)
                ) {
                    Text(if (isSaving) "Saving..." else "Save Profile")
                }

                OutlinedButton(onClick = onOpenSecurity, modifier = Modifier.fillMaxWidth()) {
                    Icon(Icons.Default.Security, contentDescription = null)
                    Spacer(Modifier.width(8.dp))
                    Text("Security, MFA & Biometrics")
                }

                OutlinedButton(
                    onClick = onLogout,
                    modifier = Modifier.fillMaxWidth(),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = TipstarsError)
                ) {
                    Text("Sign Out")
                }
            }
        }
    }
}

// 19. Security Settings Screen (Password, TOTP MFA, Active Sessions, Biometrics)
@Composable
fun SecuritySettingsScreen(
    repository: TipstarsRepository,
    sessionState: AppSessionUiState,
    onToggleBiometric: (Boolean) -> Unit,
    onUserUpdated: (UserDto) -> Unit,
    onBack: () -> Unit
) {
    val scope = rememberCoroutineScope()
    val user = sessionState.currentUser
    var sessions by remember { mutableStateOf<List<SessionInfoDto>>(emptyList()) }
    var currentPw by remember { mutableStateOf("") }
    var newPw by remember { mutableStateOf("") }
    var mfaSetup by remember { mutableStateOf<MfaSetupResponseDto?>(null) }
    var mfaCode by remember { mutableStateOf("") }
    var backupCodes by remember { mutableStateOf<List<String>>(emptyList()) }
    var feedback by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(user?.id) {
        if (user != null) {
            if (repository.getSessions() is RepoResult.Success) {
                sessions = (repository.getSessions() as RepoResult.Success).data
            }
        }
    }

    Scaffold(
        topBar = { TipstarsTopBar(title = "Security Settings", canNavigateBack = true, onBack = onBack) }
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
            feedback?.let {
                Surface(color = TipstarsSuccessBg, shape = RoundedCornerShape(10.dp)) {
                    Text(it, modifier = Modifier.padding(12.dp), color = TipstarsGreenDark)
                }
            }

            // Biometric readiness
            Card(colors = CardDefaults.cardColors(containerColor = TipstarsCard), border = BorderStroke(1.dp, TipstarsBorder)) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(14.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(Modifier.weight(1f)) {
                        Text("Biometric App Lock", style = MaterialTheme.typography.titleMedium)
                        Text("Require fingerprint/face unlock when reopening TIPSTARS", style = MaterialTheme.typography.bodyMedium, color = TipstarsTextMuted)
                    }
                    Switch(checked = sessionState.biometricEnabled, onCheckedChange = onToggleBiometric)
                }
            }

            // TOTP MFA management
            Card(colors = CardDefaults.cardColors(containerColor = TipstarsCard), border = BorderStroke(1.dp, TipstarsBorder)) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        "Two-Factor Authentication (${if (user?.mfaEnabled == true) "Enabled" else "Off"})",
                        style = MaterialTheme.typography.titleMedium,
                        color = TipstarsNavy
                    )
                    if (user?.mfaEnabled != true) {
                        Button(
                            onClick = {
                                scope.launch {
                                    when (val res = repository.setupMfa()) {
                                        is RepoResult.Success -> mfaSetup = res.data
                                        is RepoResult.Error -> feedback = res.message
                                    }
                                }
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = TipstarsGreen)
                        ) { Text("Generate TOTP Secret") }

                        mfaSetup?.let { setup ->
                            Text("Secret Key: ${setup.secret}", style = MaterialTheme.typography.labelSmall)
                            OutlinedTextField(value = mfaCode, onValueChange = { mfaCode = it }, label = { Text("Enter 6-digit code") }, modifier = Modifier.fillMaxWidth())
                            Button(onClick = {
                                scope.launch {
                                    when (val res = repository.enableMfa(mfaCode)) {
                                        is RepoResult.Success -> {
                                            backupCodes = res.data.backupCodes
                                            res.data.user?.let(onUserUpdated)
                                            mfaSetup = null
                                            feedback = "MFA enabled."
                                        }
                                        is RepoResult.Error -> feedback = res.message
                                    }
                                }
                            }) { Text("Enable MFA") }
                        }
                    } else {
                        OutlinedTextField(value = mfaCode, onValueChange = { mfaCode = it }, label = { Text("Authenticator code to disable") }, modifier = Modifier.fillMaxWidth())
                        OutlinedButton(onClick = {
                            scope.launch {
                                when (val res = repository.disableMfa(mfaCode)) {
                                    is RepoResult.Success -> {
                                        res.data.user?.let(onUserUpdated)
                                        feedback = "MFA disabled."
                                    }
                                    is RepoResult.Error -> feedback = res.message
                                }
                            }
                        }) { Text("Disable MFA") }
                    }
                    if (backupCodes.isNotEmpty()) {
                        Text("Save Backup Codes: ${backupCodes.joinToString("  ")}", style = MaterialTheme.typography.labelSmall, color = TipstarsNavy)
                    }
                }
            }

            // Password change
            Card(colors = CardDefaults.cardColors(containerColor = TipstarsCard), border = BorderStroke(1.dp, TipstarsBorder)) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Change Password", style = MaterialTheme.typography.titleMedium, color = TipstarsNavy)
                    OutlinedTextField(value = currentPw, onValueChange = { currentPw = it }, label = { Text("Current password") }, visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = newPw, onValueChange = { newPw = it }, label = { Text("New password (min 8 chars)") }, visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
                    Button(
                        onClick = {
                            scope.launch {
                                when (val res = repository.changePassword(currentPw, newPw)) {
                                    is RepoResult.Success -> {
                                        feedback = res.data
                                        currentPw = ""
                                        newPw = ""
                                    }
                                    is RepoResult.Error -> feedback = res.message
                                }
                            }
                        },
                        enabled = newPw.length >= 8
                    ) { Text("Update Password") }
                }
            }

            // Active sessions
            if (sessions.isNotEmpty()) {
                Text("Active Sessions (${sessions.size})", style = MaterialTheme.typography.titleMedium, color = TipstarsNavy)
                sessions.forEach { s ->
                    Card(colors = CardDefaults.cardColors(containerColor = TipstarsCard), border = BorderStroke(1.dp, TipstarsBorder)) {
                        Row(Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(s.userAgent ?: "TIPSTARS Client", style = MaterialTheme.typography.bodyMedium)
                                Text(if (s.isCurrent) "Current session" else "Expires ${s.expiresAt.take(10)}", style = MaterialTheme.typography.labelSmall, color = TipstarsTextMuted)
                            }
                            if (!s.isCurrent) {
                                TextButton(onClick = {
                                    scope.launch {
                                        repository.revokeSession(s.id)
                                        if (repository.getSessions() is RepoResult.Success) {
                                            sessions = (repository.getSessions() as RepoResult.Success).data
                                        }
                                    }
                                }) { Text("Revoke") }
                            }
                        }
                    }
                }
            }
        }
    }
}

// 20. Help & Support Screen
@Composable
fun HelpSupportScreen(
    repository: TipstarsRepository,
    sessionState: AppSessionUiState,
    initialReportCreator: String? = null,
    onBack: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var name by remember { mutableStateOf(sessionState.currentUser?.fullName ?: "") }
    var email by remember { mutableStateOf(sessionState.currentUser?.email ?: "") }
    var topic by remember { mutableStateOf("General Support") }
    var message by remember { mutableStateOf("") }

    var reportTarget by remember { mutableStateOf(initialReportCreator ?: "") }
    var reportReason by remember { mutableStateOf("") }
    var feedback by remember { mutableStateOf<String?>(null) }

    Scaffold(
        topBar = { TipstarsTopBar(title = "Help & Support", canNavigateBack = true, onBack = onBack) }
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
            feedback?.let {
                Surface(color = TipstarsSuccessBg, shape = RoundedCornerShape(10.dp)) {
                    Text(it, modifier = Modifier.padding(12.dp), color = TipstarsGreenDark)
                }
            }

            Card(colors = CardDefaults.cardColors(containerColor = TipstarsCard), border = BorderStroke(1.dp, TipstarsBorder)) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Frequently Asked Questions", style = MaterialTheme.typography.titleLarge, color = TipstarsNavy, modifier = Modifier.semantics { heading() })
                    Text("• Supported Currencies: NGN (default), USD, GBP, EUR, KES, GHS, ZAR. Every transaction preserves its original currency.", style = MaterialTheme.typography.bodyMedium)
                    Text("• Security & Verification: Payments, receipts, and creator earnings are verified exclusively on TIPSTARS servers.", style = MaterialTheme.typography.bodyMedium)
                    Text("• Payouts: Creators must verify a payout account and meet minimum withdrawal rules before requesting funds.", style = MaterialTheme.typography.bodyMedium)
                }
            }

            Card(colors = CardDefaults.cardColors(containerColor = TipstarsCard), border = BorderStroke(1.dp, TipstarsBorder)) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Contact TIPSTARS Support", style = MaterialTheme.typography.titleMedium, color = TipstarsNavy)
                    OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Your name") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                    OutlinedTextField(value = email, onValueChange = { email = it }, label = { Text("Email") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                    OutlinedTextField(value = topic, onValueChange = { topic = it }, label = { Text("Topic") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                    OutlinedTextField(value = message, onValueChange = { message = it }, label = { Text("How can we help? (min 10 chars)") }, modifier = Modifier.fillMaxWidth(), minLines = 3)
                    Button(
                        onClick = {
                            scope.launch {
                                when (val res = repository.submitSupportInquiry(SupportInquiryRequestDto(name.trim(), email.trim(), topic.trim(), message.trim()))) {
                                    is RepoResult.Success -> {
                                        feedback = "${res.data.message} Ref: ${res.data.referenceId}"
                                        message = ""
                                    }
                                    is RepoResult.Error -> feedback = res.message
                                }
                            }
                        },
                        enabled = name.isNotBlank() && email.contains("@") && message.trim().length >= 10,
                        modifier = Modifier.fillMaxWidth(),
                        colors = ButtonDefaults.buttonColors(containerColor = TipstarsGreen)
                    ) { Text("Send Support Inquiry") }
                }
            }

            Card(colors = CardDefaults.cardColors(containerColor = TipstarsCard), border = BorderStroke(1.dp, TipstarsBorder)) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Report Content or Creator", style = MaterialTheme.typography.titleMedium, color = TipstarsNavy)
                    OutlinedTextField(value = reportTarget, onValueChange = { reportTarget = it }, label = { Text("Creator username") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                    OutlinedTextField(value = reportReason, onValueChange = { reportReason = it }, label = { Text("Reason") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                    OutlinedButton(
                        onClick = {
                            scope.launch {
                                when (val res = repository.submitModerationReport(ModerationReportRequestDto("creator", reportTarget.trim(), reportReason.trim(), "Submitted from Android app"))) {
                                    is RepoResult.Success -> {
                                        feedback = "Report submitted (${res.data.id})."
                                        reportReason = ""
                                    }
                                    is RepoResult.Error -> feedback = res.message
                                }
                            }
                        },
                        enabled = reportTarget.isNotBlank() && reportReason.length >= 3,
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Submit Report") }
                }
            }
        }
    }
}
