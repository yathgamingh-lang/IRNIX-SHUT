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
    val Obsidian = Color(0xFF080909)
    val Graphite = Color(0xFF101112)
    val Slate = Color(0xFF171819)
    val Hairline = Color(0x33C6A052)
    val ChampagneGold = Color(0xFFC6A052)
    val GoldHighlight = Color(0xFFE4C783)
    val MutedGold = Color(0xFF8F7545)
    val SemanticSuccess = Color(0xFF34D399)
    val RubyCrimson = Color(0xFFC95B5B)
    val TextPrimary = Color(0xFFF4F0E7)
    val TextSecondary = Color(0xFFA6A39B)
}

private val IrnixColorScheme = darkColorScheme(
    primary = IrnixPalette.ChampagneGold,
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
    onError = IrnixPalette.TextPrimary,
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
