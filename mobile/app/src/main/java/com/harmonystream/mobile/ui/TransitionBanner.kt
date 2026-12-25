package com.harmonystream.mobile.ui

import android.animation.ValueAnimator
import android.os.Build
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.BlurEffect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.TileMode
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.harmonystream.mobile.playback.Transition

private val canBlur = Build.VERSION.SDK_INT >= 31

/** A song change being shown right now. [progress] runs from 0 to 1 in exactly the fade time. */
class Banner(val transition: Transition, val progress: FloatState) {
    val alpha get() = (minOf(progress.floatValue, 1 - progress.floatValue) * 10).coerceIn(0f, 1f)
}

@Composable
fun transitionBanner(): Banner? {
    val app = LocalApp.current
    val on by app.banner.collectAsStateWithLifecycle()
    val change by app.player.transition.collectAsStateWithLifecycle()
    var shown by remember { mutableStateOf<Banner?>(null) }
    LaunchedEffect(change, on) {
        shown = null
        // Android's "remove animations" setting also turns this one off.
        val c = change?.takeIf { on && it.progress() < 1 && ValueAnimator.areAnimatorsEnabled() } ?: return@LaunchedEffect
        val progress = mutableFloatStateOf(c.progress())
        shown = Banner(c, progress)
        // Read from the clock, so it stays in step with the sound even after the app was in the background.
        while (progress.floatValue < 1) withFrameNanos { progress.floatValue = c.progress() }
        shown = null
    }
    return shown
}

fun Modifier.bannerBlur(banner: Banner?): Modifier = if (banner == null || !canBlur) this else graphicsLayer {
    val r = 14.dp.toPx() * banner.alpha
    renderEffect = if (r > .5f) BlurEffect(r, r, TileMode.Clamp) else null
}

private val brackets = Regex("""[(\[][^)\]]*[)\]]""")

private fun tidy(s: String): String {
    val c = s.replace(brackets, "").replace(Regex("\\s+"), " ").trim().ifEmpty { s }
    return if (c.length > 38) c.take(37) + "…" else c
}

/** The web app's TransitionBanner: glass over the player while the new title sweeps across it, right to left, once. */
@Composable
fun TransitionBanner(banner: Banner, modifier: Modifier) {
    val glass = if (canBlur) listOf(.66f, .45f) else listOf(.94f, .9f) // older phones cannot blur, so cover instead
    Box(
        modifier.clearAndSetSemantics {}.graphicsLayer { alpha = banner.alpha }
            .background(Brush.linearGradient(glass.map { Color(0xFF080A0C).copy(it) })),
        Alignment.CenterStart,
    ) {
        Box(
            Modifier.fillMaxSize().graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }.drawWithContent {
                drawContent()
                drawRect(Brush.horizontalGradient(0f to Color.Transparent, .09f to Color.Black, .91f to Color.Black, 1f to Color.Transparent), blendMode = BlendMode.DstIn)
            },
            Alignment.CenterStart,
        ) {
            Row(
                // As wide as the text needs, starting just off the right edge and ending just off the left one.
                Modifier.layout { m, c ->
                    val p = m.measure(Constraints())
                    layout(c.maxWidth, p.height) { p.placeWithLayer(0, 0) { translationX = c.maxWidth - (c.maxWidth + p.width) * banner.progress.floatValue } }
                },
                Arrangement.spacedBy(28.dp), Alignment.CenterVertically,
            ) {
                Text(
                    tidy(banner.transition.to.title), maxLines = 1, softWrap = false,
                    style = Type.h1.copy(fontSize = 24.sp, brush = Brush.linearGradient(0f to Color.White, .45f to Hs.accent, .8f to Color.White)),
                )
                Text(banner.transition.to.artist.uppercase(), maxLines = 1, softWrap = false, style = Type.strong.copy(letterSpacing = .22.em, color = Color.White.copy(.72f)))
            }
        }
        Box(
            Modifier.align(Alignment.BottomCenter).padding(horizontal = 34.dp).padding(bottom = 8.dp).fillMaxWidth().height(2.dp)
                .graphicsLayer { scaleX = 1 - banner.progress.floatValue; transformOrigin = TransformOrigin(0f, .5f) }
                .background(Hs.accent, CircleShape),
        )
    }
}
