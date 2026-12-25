package com.harmonystream.mobile.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.harmonystream.mobile.R

/** The design tokens from the web app's styles.css. */
object Hs {
    val bg = Color(0xFF0B0C0E)
    val panel = Color(0xFF14161A)
    val elev = Color(0xFF1C1F25)
    val hover = Color(0xFF242831)
    val text = Color(0xFFF2F3F5)
    val muted = Color(0xFF9AA1AB)
    val accent = Color(0xFF2EE6A6)
    val accentInk = Color(0xFF04130D)
    val danger = Color(0xFFFF6B6B)
    val line = Color(0xFF3A3F4A)
    val bar = Color(0xFF4A4F5A)
    val liked = Brush.linearGradient(listOf(Color(0xFF1F7A5A), accent))
}

@OptIn(ExperimentalTextApi::class)
private fun manrope(w: Int) = Font(R.font.manrope, FontWeight(w), variationSettings = FontVariation.Settings(FontVariation.weight(w)))
private val Manrope = FontFamily(manrope(400), manrope(600), manrope(700), manrope(800))

object Type {
    private val base = TextStyle(fontFamily = Manrope, color = Hs.text, fontSize = 14.sp, lineHeight = 20.sp)
    val body = base
    val sub = base.copy(fontSize = 13.sp, lineHeight = 18.sp, color = Hs.muted)
    val strong = base.copy(fontWeight = FontWeight(700))
    val h1 = base.copy(fontSize = 30.sp, lineHeight = 34.sp, fontWeight = FontWeight(800), letterSpacing = (-0.03).em)
    val h2 = base.copy(fontSize = 21.sp, lineHeight = 26.sp, fontWeight = FontWeight(800), letterSpacing = (-0.02).em)
    val time = base.copy(fontSize = 12.sp, lineHeight = 16.sp, color = Hs.muted, fontFeatureSettings = "tnum")
}

@Composable
fun HarmonyTheme(content: @Composable () -> Unit) = MaterialTheme(
    colorScheme = darkColorScheme(
        primary = Hs.accent, onPrimary = Hs.accentInk, background = Hs.bg, onBackground = Hs.text,
        surface = Hs.panel, onSurface = Hs.text, onSurfaceVariant = Hs.muted, surfaceVariant = Hs.elev,
        surfaceContainer = Hs.hover, surfaceContainerLow = Hs.panel, surfaceContainerHigh = Hs.elev, surfaceContainerHighest = Hs.hover,
        error = Hs.danger, outline = Hs.line,
    ),
    typography = Typography().run {
        copy(bodyLarge = Type.body, bodyMedium = Type.body, bodySmall = Type.sub, labelLarge = Type.strong, titleLarge = Type.h2, headlineSmall = Type.h2)
    },
    content = content,
)
