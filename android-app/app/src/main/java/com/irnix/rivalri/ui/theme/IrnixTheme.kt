package com.irnix.rivalri.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

object IrnixPalette {
    val Obsidian = Color(0xFF050607)
    val Graphite = Color(0xFF0B0E12)
    val Slate = Color(0xFF10141A)
    val Hairline = Color(0x1FFFFFFF)
    val ElectricGreen = Color(0xFF22FF88)
    val RubyCrimson = Color(0xFFE11D48)
    val TextPrimary = Color(0xFFF4F6F8)
    val TextSecondary = Color(0xFF9CA3AF)
}

private val IrnixColorScheme = darkColorScheme(
    primary = IrnixPalette.ElectricGreen,
    onPrimary = IrnixPalette.Obsidian,
    secondary = IrnixPalette.Slate,
    onSecondary = IrnixPalette.TextPrimary,
    background = IrnixPalette.Obsidian,
    onBackground = IrnixPalette.TextPrimary,
    surface = IrnixPalette.Graphite,
    onSurface = IrnixPalette.TextPrimary,
    surfaceVariant = IrnixPalette.Slate,
    onSurfaceVariant = IrnixPalette.TextSecondary,
    error = IrnixPalette.RubyCrimson,
    onError = Color.White,
    outline = IrnixPalette.Hairline,
)

private val IrnixTypography = Typography(
    titleLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Bold,
        fontSize = 20.sp,
        letterSpacing = (-0.3).sp,
        color = IrnixPalette.TextPrimary,
    ),
    titleMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 15.sp,
        color = IrnixPalette.TextPrimary,
    ),
    bodyMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 13.sp,
        color = IrnixPalette.TextSecondary,
    ),
    labelSmall = TextStyle(
        fontFamily = FontFamily.Monospace,
        fontWeight = FontWeight.Medium,
        fontSize = 11.sp,
        letterSpacing = 0.6.sp,
    ),
)

@Composable
fun IrnixTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = IrnixColorScheme,
        typography = IrnixTypography,
        content = content,
    )
}
