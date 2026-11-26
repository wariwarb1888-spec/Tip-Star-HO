package com.tipstars.app.ui.screens

import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Fingerprint
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.VerifiedUser
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import com.tipstars.app.R
import com.tipstars.app.data.remote.RegisterRequestDto
import com.tipstars.app.data.remote.UserDto
import com.tipstars.app.data.repository.RepoResult
import com.tipstars.app.data.repository.TipstarsRepository
import com.tipstars.app.ui.components.TipstarsLogoBadge
import com.tipstars.app.ui.components.TipstarsTopBar
import com.tipstars.app.ui.theme.*
import com.tipstars.app.ui.viewmodel.AppSessionUiState
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

// 1. Splash Screen
@Composable
fun SplashScreen(
    sessionState: AppSessionUiState,
    onNavigateOnboarding: () -> Unit,
    onNavigateHome: () -> Unit,
    onRetryBootstrap: () -> Unit
) {
    LaunchedEffect(sessionState.isBootstrapping, sessionState.bootstrapError, sessionState.onboardingDone) {
        if (!sessionState.isBootstrapping && sessionState.bootstrapError == null) {
            delay(550)
            if (sessionState.onboardingDone) {
                onNavigateHome()
            } else {
                onNavigateOnboarding()
            }
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(TipstarsNavy),
        contentAlignment = Alignment.Center
    ) {
        Column(
            modifier = Modifier.padding(28.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            TipstarsLogoBadge(sizeDp = 104)
            Text(
                text = stringResource(id = R.string.app_name),
                style = MaterialTheme.typography.displaySmall,
                color = Color.White,
                fontWeight = FontWeight.Bold
            )
            Text(
                text = stringResource(id = R.string.tagline),
                style = MaterialTheme.typography.bodyLarge,
                color = TipstarsLime,
                textAlign = TextAlign.Center
            )
            if (sessionState.isBootstrapping) {
                CircularProgressIndicator(color = TipstarsLime, modifier = Modifier.padding(top = 8.dp))
            } else if (sessionState.bootstrapError != null) {
                Text(
                    text = sessionState.bootstrapError,
                    color = Color(0xFFFCA5A5),
                    textAlign = TextAlign.Center,
                    style = MaterialTheme.typography.bodyMedium
                )
                Button(
                    onClick = onRetryBootstrap,
                    colors = ButtonDefaults.buttonColors(containerColor = TipstarsGreen)
                ) {
                    Text("Retry Connection")
                }
            }
        }
    }
}

// 2. Onboarding Screen
@Composable
fun OnboardingScreen(
    onFinishOnboarding: () -> Unit,
    onSignIn: () -> Unit
) {
    var step by remember { mutableIntStateOf(0) }
    val slides = listOf(
        Triple(
            "See a Build You Believe In? Tip It.",
            "Discover remarkable creators, independent builders, educators, and verified organisations across Africa and worldwide.",
            "Transparent fees & multi-currency support starting with NGN."
        ),
        Triple(
            "Every Tip Verified Server-Side",
            "TIPSTARS displays the full fee breakdown, indicative conversion rate, and conversion fee before you authorise any tip.",
            "Official receipts and double-entry ledger protection."
        ),
        Triple(
            "Built for Creators & Supporters",
            "Track supported projects, manage creator earnings, verify payout accounts, and request withdrawals securely.",
            "Protected with TOTP MFA and biometric lock readiness."
        )
    )

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(TipstarsSurface)
            .padding(24.dp),
        verticalArrangement = Arrangement.SpaceBetween
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            TipstarsLogoBadge(sizeDp = 44)
            TextButton(onClick = onFinishOnboarding) {
                Text("Skip", color = TipstarsTextMuted)
            }
        }

        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Text(
                text = "STEP ${step + 1} OF ${slides.size}",
                style = MaterialTheme.typography.labelSmall,
                color = TipstarsGreen
            )
            Text(
                text = slides[step].first,
                style = MaterialTheme.typography.displaySmall,
                color = TipstarsNavy,
                modifier = Modifier.semantics { heading() }
            )
            Text(
                text = slides[step].second,
                style = MaterialTheme.typography.bodyLarge,
                color = TipstarsTextPrimary
            )
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = Color(0xFFECFDF5),
                border = androidx.compose.foundation.BorderStroke(1.dp, Color(0xFFA7F3D0))
            ) {
                Row(
                    modifier = Modifier.padding(14.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(Icons.Default.VerifiedUser, contentDescription = null, tint = TipstarsGreen)
                    Text(
                        text = slides[step].third,
                        style = MaterialTheme.typography.bodyMedium,
                        color = TipstarsGreenDark
                    )
                }
            }
        }

        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                if (step > 0) {
                    OutlinedButton(
                        onClick = { step -= 1 },
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Back")
                    }
                }
                Button(
                    onClick = {
                        if (step < slides.lastIndex) step += 1 else onFinishOnboarding()
                    },
                    modifier = Modifier.weight(1f),
                    colors = ButtonDefaults.buttonColors(containerColor = TipstarsGreen)
                ) {
                    Text(if (step < slides.lastIndex) "Continue" else "Explore TIPSTARS")
                }
            }
            TextButton(
                onClick = {
                    onFinishOnboarding()
                    onSignIn()
                },
                modifier = Modifier.fillMaxWidth()
            ) {
                Text("Already have a TIPSTARS account? Sign in", color = TipstarsNavy)
            }
        }
    }
}

// 3. Registration Screen
@Composable
fun RegisterScreen(
    repository: TipstarsRepository,
    onRegistered: (UserDto) -> Unit,
    onNavigateLogin: () -> Unit,
    onBack: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var fullName by remember { mutableStateOf("") }
    var username by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var country by remember { mutableStateOf("Nigeria") }
    var password by remember { mutableStateOf("") }
    var accountType by remember { mutableStateOf("supporter") }
    var acceptedPolicies by remember { mutableStateOf(false) }
    var isLoading by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    Scaffold(
        topBar = { TipstarsTopBar(title = "Join TIPSTARS", canNavigateBack = true, onBack = onBack) }
    ) { padding ->
        Column(
            modifier = Modifier
                .padding(padding)
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text(
                text = "Create your TIPSTARS account",
                style = MaterialTheme.typography.headlineMedium,
                color = TipstarsNavy,
                modifier = Modifier.semantics { heading() }
            )
            OutlinedTextField(
                value = fullName,
                onValueChange = { fullName = it },
                label = { Text("Full name") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true
            )
            OutlinedTextField(
                value = username,
                onValueChange = { username = it.lowercase().filter { ch -> ch.isLetterOrDigit() || ch == '_' || ch == '-' } },
                label = { Text("Unique username") },
                prefix = { Text("@") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true
            )
            OutlinedTextField(
                value = email,
                onValueChange = { email = it },
                label = { Text("Email address") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                modifier = Modifier.fillMaxWidth(),
                singleLine = true
            )
            OutlinedTextField(
                value = country,
                onValueChange = { country = it },
                label = { Text("Country") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true
            )
            OutlinedTextField(
                value = password,
                onValueChange = { password = it },
                label = { Text("Password (min 8 chars)") },
                visualTransformation = PasswordVisualTransformation(),
                modifier = Modifier.fillMaxWidth(),
                singleLine = true
            )

            Text("Account type", style = MaterialTheme.typography.titleMedium, color = TipstarsNavy)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("supporter" to "Supporter", "creator" to "Creator", "organisation" to "Organisation").forEach { (id, label) ->
                    FilterChip(
                        selected = accountType == id,
                        onClick = { accountType = id },
                        label = { Text(label) }
                    )
                }
            }

            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = acceptedPolicies, onCheckedChange = { acceptedPolicies = it })
                Text(
                    text = "I accept the TIPSTARS Terms of Service and Privacy Policy.",
                    style = MaterialTheme.typography.bodyMedium
                )
            }

            if (errorMessage != null) {
                Text(errorMessage!!, color = TipstarsError, style = MaterialTheme.typography.bodyMedium)
            }

            Button(
                onClick = {
                    scope.launch {
                        isLoading = true
                        errorMessage = null
                        val res = repository.register(
                            RegisterRequestDto(
                                fullName = fullName.trim(),
                                username = username.trim(),
                                email = email.trim(),
                                password = password,
                                country = country.trim(),
                                accountType = accountType,
                                acceptTerms = acceptedPolicies,
                                acceptPrivacy = acceptedPolicies
                            )
                        )
                        isLoading = false
                        when (res) {
                            is RepoResult.Success -> {
                                val user = res.data.user
                                if (user != null) onRegistered(user)
                            }
                            is RepoResult.Error -> errorMessage = res.message
                        }
                    }
                },
                enabled = !isLoading && acceptedPolicies && fullName.isNotBlank() && username.length >= 3 && password.length >= 8,
                modifier = Modifier.fillMaxWidth(),
                colors = ButtonDefaults.buttonColors(containerColor = TipstarsGreen)
            ) {
                if (isLoading) CircularProgressIndicator(color = Color.White, modifier = Modifier.size(18.dp))
                else Text("Create Account")
            }

            TextButton(onClick = onNavigateLogin, modifier = Modifier.fillMaxWidth()) {
                Text("Already registered? Log in")
            }
        }
    }
}

// 4. Login Screen (Password + TOTP MFA + Biometric Readiness)
@Composable
fun LoginScreen(
    repository: TipstarsRepository,
    sessionState: AppSessionUiState,
    onLoggedIn: (UserDto) -> Unit,
    onBiometricUnlocked: () -> Unit,
    onNavigateRegister: () -> Unit,
    onBack: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var identifier by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var mfaChallengeToken by remember { mutableStateOf<String?>(null) }
    var mfaCode by remember { mutableStateOf("") }
    var isLoading by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    val biometricAvailable = remember(context) {
        BiometricManager.from(context).canAuthenticate(
            BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL
        ) == BiometricManager.BIOMETRIC_SUCCESS
    }

    fun launchBiometricPrompt() {
        val activity = context as? FragmentActivity ?: return
        val executor = ContextCompat.getMainExecutor(context)
        val prompt = BiometricPrompt(
            activity,
            executor,
            object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                    onBiometricUnlocked()
                }
                override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                    errorMessage = errString.toString()
                }
            }
        )
        val info = BiometricPrompt.PromptInfo.Builder()
            .setTitle("Unlock TIPSTARS Session")
            .setSubtitle("Verify your identity to access your TIPSTARS account")
            .setAllowedAuthenticators(
                BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL
            )
            .build()
        prompt.authenticate(info)
    }

    Scaffold(
        topBar = { TipstarsTopBar(title = "Sign In to TIPSTARS", canNavigateBack = true, onBack = onBack) }
    ) { padding ->
        Column(
            modifier = Modifier
                .padding(padding)
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            TipstarsLogoBadge(sizeDp = 56)
            Text(
                text = if (mfaChallengeToken == null) "Welcome back" else "Two-Factor Verification",
                style = MaterialTheme.typography.headlineMedium,
                color = TipstarsNavy,
                modifier = Modifier.semantics { heading() }
            )

            if (sessionState.hasSavedToken && sessionState.biometricEnabled && biometricAvailable && mfaChallengeToken == null) {
                OutlinedButton(
                    onClick = { launchBiometricPrompt() },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Icon(Icons.Default.Fingerprint, contentDescription = "Unlock with biometrics")
                    Spacer(Modifier.width(8.dp))
                    Text("Unlock Saved Session with Biometrics")
                }
            }

            if (mfaChallengeToken == null) {
                OutlinedTextField(
                    value = identifier,
                    onValueChange = { identifier = it },
                    label = { Text("Email or username") },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true
                )
                OutlinedTextField(
                    value = password,
                    onValueChange = { password = it },
                    label = { Text("Password") },
                    visualTransformation = PasswordVisualTransformation(),
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true
                )

                if (errorMessage != null) {
                    Text(errorMessage!!, color = TipstarsError, style = MaterialTheme.typography.bodyMedium)
                }

                Button(
                    onClick = {
                        scope.launch {
                            isLoading = true
                            errorMessage = null
                            when (val res = repository.login(identifier, password)) {
                                is RepoResult.Success -> {
                                    if (res.data.mfaRequired && !res.data.mfaChallengeToken.isNullOrBlank()) {
                                        mfaChallengeToken = res.data.mfaChallengeToken
                                    } else if (res.data.user != null) {
                                        onLoggedIn(res.data.user)
                                    }
                                }
                                is RepoResult.Error -> errorMessage = res.message
                            }
                            isLoading = false
                        }
                    },
                    enabled = !isLoading && identifier.isNotBlank() && password.isNotBlank(),
                    modifier = Modifier.fillMaxWidth(),
                    colors = ButtonDefaults.buttonColors(containerColor = TipstarsGreen)
                ) {
                    if (isLoading) CircularProgressIndicator(color = Color.White, modifier = Modifier.size(18.dp))
                    else Text("Log In")
                }
            } else {
                Text(
                    text = "Enter the 6-digit code from your authenticator app or a recovery backup code.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = TipstarsTextMuted
                )
                OutlinedTextField(
                    value = mfaCode,
                    onValueChange = { mfaCode = it },
                    label = { Text("Authenticator / backup code") },
                    leadingIcon = { Icon(Icons.Default.Lock, contentDescription = null) },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true
                )
                if (errorMessage != null) {
                    Text(errorMessage!!, color = TipstarsError, style = MaterialTheme.typography.bodyMedium)
                }
                Button(
                    onClick = {
                        scope.launch {
                            isLoading = true
                            errorMessage = null
                            when (val res = repository.verifyMfaLogin(mfaChallengeToken!!, mfaCode)) {
                                is RepoResult.Success -> {
                                    res.data.user?.let(onLoggedIn)
                                }
                                is RepoResult.Error -> errorMessage = res.message
                            }
                            isLoading = false
                        }
                    },
                    enabled = !isLoading && mfaCode.length >= 6,
                    modifier = Modifier.fillMaxWidth(),
                    colors = ButtonDefaults.buttonColors(containerColor = TipstarsGreen)
                ) {
                    if (isLoading) CircularProgressIndicator(color = Color.White, modifier = Modifier.size(18.dp))
                    else Text("Verify & Sign In")
                }
            }

            TextButton(onClick = onNavigateRegister, modifier = Modifier.fillMaxWidth()) {
                Text("New to TIPSTARS? Create an account")
            }
        }
    }
}
