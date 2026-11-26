package com.tipstars.app.ui.components

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.tipstars.app.BuildConfig
import com.tipstars.app.R
import com.tipstars.app.data.remote.CurrencyConfigDto
import com.tipstars.app.ui.theme.*
import java.text.NumberFormat
import java.util.Locale

fun formatMinorAmount(
    amountMinor: Long,
    currencyCode: String,
    currencies: List<CurrencyConfigDto> = emptyList()
): String {
    val cfg = currencies.firstOrNull { it.code.equals(currencyCode, ignoreCase = true) }
    val divisor = (cfg?.minorUnitsPerMajor ?: 100).toDouble()
    val symbol = cfg?.symbol ?: when (currencyCode.uppercase()) {
        "NGN" -> "₦"
        "USD" -> "$"
        "GBP" -> "£"
        "EUR" -> "€"
        "KES" -> "KSh"
        "GHS" -> "₵"
        "ZAR" -> "R"
        else -> "$currencyCode "
    }
    val major = amountMinor.toDouble() / divisor
    val nf = NumberFormat.getNumberInstance(Locale.US).apply {
        minimumFractionDigits = 2
        maximumFractionDigits = 2
    }
    return "$symbol${nf.format(major)} ${currencyCode.uppercase()}"
}

fun resolveMediaUrl(rawUrl: String?): String? {
    if (rawUrl.isNullOrBlank()) return null
    if (rawUrl.startsWith("http://") || rawUrl.startsWith("https://")) return rawUrl
    val base = BuildConfig.TIPSTARS_API_BASE_URL.trimEnd('/')
    val path = if (rawUrl.startsWith("/")) rawUrl else "/$rawUrl"
    return "$base$path"
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TipstarsTopBar(
    title: String,
    canNavigateBack: Boolean = false,
    onBack: () -> Unit = {},
    actions: @Composable RowScope.() -> Unit = {}
) {
    TopAppBar(
        title = {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                if (!canNavigateBack) {
                    Image(
                        painter = painterResource(id = R.drawable.tipstars_logo),
                        contentDescription = stringResource(id = R.string.logo_description),
                        modifier = Modifier
                            .size(30.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(Color.White),
                        contentScale = ContentScale.Crop
                    )
                }
                Text(
                    text = title,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    style = MaterialTheme.typography.titleLarge,
                    modifier = Modifier.semantics { heading() }
                )
            }
        },
        navigationIcon = {
            if (canNavigateBack) {
                IconButton(onClick = onBack) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                        contentDescription = "Navigate back"
                    )
                }
            }
        },
        actions = actions,
        colors = TopAppBarDefaults.topAppBarColors(
            containerColor = TipstarsNavy,
            titleContentColor = Color.White,
            navigationIconContentColor = Color.White,
            actionIconContentColor = Color.White
        )
    )
}

@Composable
fun TipstarsLogoBadge(modifier: Modifier = Modifier, sizeDp: Int = 72) {
    Image(
        painter = painterResource(id = R.drawable.tipstars_logo),
        contentDescription = stringResource(id = R.string.logo_description),
        modifier = modifier
            .size(sizeDp.dp)
            .clip(RoundedCornerShape(16.dp))
            .background(Color.White)
            .border(1.dp, TipstarsBorder, RoundedCornerShape(16.dp)),
        contentScale = ContentScale.Crop
    )
}

@Composable
fun AvatarImage(
    url: String?,
    displayName: String,
    sizeDp: Int = 48
) {
    val resolved = resolveMediaUrl(url)
    if (resolved != null) {
        AsyncImage(
            model = resolved,
            contentDescription = "$displayName profile photo",
            modifier = Modifier
                .size(sizeDp.dp)
                .clip(CircleShape)
                .border(1.dp, TipstarsBorder, CircleShape),
            contentScale = ContentScale.Crop
        )
    } else {
        val initials = displayName
            .split(" ")
            .filter { it.isNotBlank() }
            .take(2)
            .joinToString("") { it.first().uppercase() }
            .ifBlank { "TS" }
        Box(
            modifier = Modifier
                .size(sizeDp.dp)
                .clip(CircleShape)
                .background(TipstarsNavy),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = initials,
                color = Color.White,
                fontWeight = FontWeight.Bold,
                style = MaterialTheme.typography.titleMedium
            )
        }
    }
}

@Composable
fun LoadingStateBox(label: String = "Loading from TIPSTARS...") {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .padding(32.dp),
        contentAlignment = Alignment.Center
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            CircularProgressIndicator(color = TipstarsGreen)
            Text(
                text = label,
                style = MaterialTheme.typography.bodyMedium,
                color = TipstarsTextMuted
            )
        }
    }
}

@Composable
fun ErrorRetryCard(
    message: String,
    onRetry: () -> Unit
) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = TipstarsErrorBg),
        border = androidx.compose.foundation.BorderStroke(1.dp, Color(0xFFFECACA))
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Icon(Icons.Default.Warning, contentDescription = null, tint = TipstarsError)
                Text(
                    text = message,
                    color = TipstarsError,
                    style = MaterialTheme.typography.bodyMedium
                )
            }
            OutlinedButton(onClick = onRetry) {
                Icon(Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text("Retry")
            }
        }
    }
}

@Composable
fun OfflineBanner() {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        color = TipstarsWarningBg,
        shape = RoundedCornerShape(10.dp),
        border = androidx.compose.foundation.BorderStroke(1.dp, Color(0xFFFDE68A))
    ) {
        Text(
            text = "Offline read-only mode: showing cached content. Financial actions require a live connection.",
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
            style = MaterialTheme.typography.labelMedium,
            color = TipstarsWarning
        )
    }
}

@Composable
fun KeyValueRow(label: String, value: String, boldValue: Boolean = false) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 3.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodyMedium,
            color = TipstarsTextMuted
        )
        Text(
            text = value,
            style = MaterialTheme.typography.bodyMedium.copy(
                fontFamily = FontFamily.Monospace,
                fontWeight = if (boldValue) FontWeight.Bold else FontWeight.Medium
            ),
            color = TipstarsTextPrimary
        )
    }
}
