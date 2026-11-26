package com.tipstars.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val TipstarsLightColorScheme = lightColorScheme(
    primary = TipstarsGreen,
    onPrimary = Color.White,
    primaryContainer = Color(0xFFE7F7DA),
    onPrimaryContainer = TipstarsGreenDark,
    secondary = TipstarsNavy,
    onSecondary = Color.White,
    secondaryContainer = Color(0xFFE2E8F0),
    onSecondaryContainer = TipstarsNavy,
    tertiary = TipstarsLime,
    onTertiary = TipstarsNavy,
    background = TipstarsSurface,
    onBackground = TipstarsTextPrimary,
    surface = TipstarsCard,
    onSurface = TipstarsTextPrimary,
    surfaceVariant = Color(0xFFF1F5F9),
    onSurfaceVariant = TipstarsTextMuted,
    outline = TipstarsBorder,
    error = TipstarsError,
    onError = Color.White
)

@Composable
fun TipstarsTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = TipstarsLightColorScheme,
        typography = TipstarsTypography,
        content = content
    )
}
