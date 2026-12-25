package com.harmonystream.mobile.ui

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.horizontalDrag
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import coil3.compose.AsyncImage
import com.harmonystream.mobile.HarmonyApp
import com.harmonystream.mobile.core.Track
import com.harmonystream.mobile.core.fmtTime
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.sin

val LocalApp = staticCompositionLocalOf<HarmonyApp> { error("no app") }

@Composable
fun IconBtn(icon: ImageVector, label: String, modifier: Modifier = Modifier, tint: Color = Hs.muted, size: Dp = 22.dp, enabled: Boolean = true, onClick: () -> Unit) {
    Box(modifier.size(48.dp).clip(CircleShape).clickable(enabled = enabled, onClickLabel = label, onClick = onClick), Alignment.Center) {
        Icon(icon, label, Modifier.size(size).alpha(if (enabled) 1f else .4f), tint)
    }
}

@Composable
fun Artwork(url: String?, modifier: Modifier = Modifier) {
    Box(modifier.background(Hs.hover), Alignment.Center) {
        if (url.isNullOrEmpty()) Icon(Icons.Logo, null, Modifier.fillMaxSize(.42f), Hs.muted)
        else AsyncImage(url, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
    }
}

@Composable
fun PillButton(text: String, modifier: Modifier = Modifier, enabled: Boolean = true, quiet: Boolean = false, onClick: () -> Unit) {
    Box(
        modifier.heightIn(min = 48.dp).clip(CircleShape).background(if (quiet) Hs.elev else Hs.accent).alpha(if (enabled) 1f else .5f)
            .clickable(enabled = enabled, onClick = onClick).padding(horizontal = 22.dp, vertical = 12.dp),
        Alignment.Center,
    ) { Text(text, style = Type.strong, color = if (quiet) Hs.text else Hs.accentInk) }
}

@Composable
fun BigPlay(label: String, onClick: () -> Unit) {
    Box(Modifier.size(56.dp).clip(CircleShape).background(Hs.accent).clickable(onClickLabel = label, onClick = onClick), Alignment.Center) {
        Icon(Icons.Play, label, Modifier.size(26.dp), Hs.accentInk)
    }
}

@Composable
fun Empty(text: String, modifier: Modifier = Modifier) = Text(text, modifier.padding(horizontal = 16.dp, vertical = 24.dp), style = Type.body, color = Hs.muted)

/** One song. Tap plays it, long press or the dots open its menu. */
@Composable
fun TrackRow(track: Track, onPlay: () -> Unit, modifier: Modifier = Modifier, onRemove: (() -> Unit)? = null) {
    val app = LocalApp.current
    val player by app.player.state.collectAsStateWithLifecycle()
    val offline by app.offline.items.collectAsStateWithLifecycle()
    val progress by app.offline.progress.collectAsStateWithLifecycle()
    val active = player.current?.videoId == track.videoId
    var menu by remember { mutableStateOf(false) }
    Row(
        modifier.fillMaxWidth()
            .combinedClickable(onLongClickLabel = "More options", onLongClick = { menu = true }, onClickLabel = if (active && player.playing) "Pause" else "Play") {
                if (active) app.player.togglePlay() else onPlay()
            }
            .padding(start = 16.dp, top = 6.dp, bottom = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(48.dp).clip(RoundedCornerShape(6.dp)), Alignment.Center) {
            Artwork(track.thumbnail, Modifier.fillMaxSize())
            if (active) {
                Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = .55f)), Alignment.Center) {
                    if (player.loading) Spinner(20.dp) else Equalizer(player.playing)
                }
            }
        }
        Column(Modifier.weight(1f).padding(start = 12.dp)) {
            Text(track.title, style = Type.strong, color = if (active) Hs.accent else Hs.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Row(verticalAlignment = Alignment.CenterVertically) {
                val pct = progress[track.videoId]
                if (pct != null) {
                    CircularProgressIndicator({ pct }, Modifier.padding(end = 6.dp).size(12.dp), Hs.accent, 2.dp, Hs.line)
                } else if (offline.any { it.track.videoId == track.videoId }) {
                    Icon(Icons.Download, "Downloaded", Modifier.padding(end = 4.dp).size(14.dp), Hs.accent)
                }
                Text(track.artist, Modifier.weight(1f, fill = false), style = Type.sub, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (track.duration > 0) Text("  ${fmtTime(track.duration.toLong())}", style = Type.time)
            }
        }
        LikeButton(track)
        IconBtn(Icons.More, "More options for ${track.title}") { menu = true }
    }
    if (menu) TrackMenu(track, onRemove) { menu = false }
}

@Composable
fun LikeButton(track: Track, size: Dp = 22.dp) {
    val app = LocalApp.current
    val liked by app.library.likedTracks.collectAsStateWithLifecycle()
    val on = liked.any { it.videoId == track.videoId }
    IconBtn(if (on) Icons.HeartFill else Icons.Heart, if (on) "Unlike ${track.title}" else "Like ${track.title}", tint = if (on) Hs.accent else Hs.muted, size = size) {
        app.library.toggleLike(track)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Sheet(onClose: () -> Unit, content: @Composable ColumnScope.() -> Unit) =
    ModalBottomSheet(onClose, containerColor = Hs.elev, contentColor = Hs.text) { Column(Modifier.padding(bottom = 16.dp), content = content) }

@Composable
fun SheetItem(icon: ImageVector, text: String, tint: Color = Hs.text, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 24.dp, vertical = 14.dp), Arrangement.spacedBy(18.dp), Alignment.CenterVertically) {
        Icon(icon, null, Modifier.size(22.dp), if (tint == Hs.text) Hs.muted else tint)
        Text(text, style = Type.strong, color = tint, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
fun TrackMenu(track: Track, onRemove: (() -> Unit)? = null, onClose: () -> Unit) {
    val app = LocalApp.current
    val offline by app.offline.items.collectAsStateWithLifecycle()
    val saved = offline.any { it.track.videoId == track.videoId }
    var adding by remember { mutableStateOf(false) }
    if (adding) return AddToPlaylist(track, onClose)
    Sheet(onClose) {
        Row(Modifier.padding(horizontal = 24.dp).padding(bottom = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Artwork(track.thumbnail, Modifier.size(48.dp).clip(RoundedCornerShape(6.dp)))
            Column(Modifier.padding(start = 12.dp)) {
                Text(track.title, style = Type.strong, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(track.artist, style = Type.sub, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        SheetItem(Icons.Next, "Play next") { app.player.playNext(track); onClose() }
        SheetItem(Icons.Queue, "Add to queue") { app.player.addToQueue(track); onClose() }
        SheetItem(Icons.Plus, "Add to playlist") { adding = true }
        if (saved) SheetItem(Icons.Trash, "Remove download") { app.offline.remove(track.videoId); onClose() }
        else SheetItem(Icons.Download, "Download") { app.offline.download(listOf(track)); onClose() }
        if (onRemove != null) SheetItem(Icons.Trash, "Remove from this playlist", Hs.danger) { onRemove(); onClose() }
    }
}

@Composable
fun AddToPlaylist(track: Track, onClose: () -> Unit) {
    val app = LocalApp.current
    val scope = rememberCoroutineScope()
    val playlists by app.library.playlists.collectAsStateWithLifecycle()
    var naming by remember { mutableStateOf(false) }
    if (naming) {
        return NameDialog("New playlist", "", "Create", onClose) { name ->
            scope.launch {
                app.library.createPlaylist(name)?.let { app.library.addToPlaylist(it, track) }
                onClose()
            }
        }
    }
    Sheet(onClose) {
        Text("Add to playlist", Modifier.padding(horizontal = 24.dp, vertical = 8.dp), style = Type.h2)
        SheetItem(Icons.Plus, "New playlist", Hs.accent) { naming = true }
        playlists.forEach { p -> SheetItem(Icons.Logo, p.name) { app.library.addToPlaylist(p, track); onClose() } }
    }
}

@Composable
fun Spinner(size: Dp, color: Color = Hs.accent) = CircularProgressIndicator(Modifier.size(size), color, 2.dp)

@Composable
fun Equalizer(moving: Boolean) {
    val t = rememberInfiniteTransition(label = "eq")
    val heights = listOf(0, 200, 400).map { delay ->
        t.animateFloat(.3f, 1f, infiniteRepeatable(tween(450, delay, LinearEasing), RepeatMode.Reverse), label = "bar")
    }
    Canvas(Modifier.size(16.dp)) {
        val w = size.width / 5
        heights.forEachIndexed { i, h ->
            val bar = size.height * if (moving) h.value else .3f
            drawRoundRect(Hs.accent, Offset(i * 2 * w, size.height - bar), Size(w, bar), CornerRadius(w / 2))
        }
    }
}

/** WaveSeek.tsx: a stable, track-specific bar shape. It is decorative, derived from the video id and not the audio. */
fun waveShape(seed: String, n: Int): FloatArray {
    var h = -2128831035
    for (c in seed) h = (h xor c.code) * 16777619
    var a = h
    fun rand(): Float {
        a += 0x6d2b79f5
        var t = (a xor (a ushr 15)) * (1 or a)
        t = (t + (t xor (t ushr 7)) * (61 or t)) xor t
        return ((t xor (t ushr 14)).toLong() and 0xffffffffL) / 4294967296f
    }
    val raw = FloatArray(n) { .2f + .8f * rand() }
    return FloatArray(n) { i ->
        val v = raw[i]
        val s = .5f * v + .25f * (raw.getOrElse(i - 1) { v } + raw.getOrElse(i + 1) { v })
        (s * 1.3f * (.6f + .4f * sin(PI * (i + .5) / n).toFloat())).coerceIn(.16f, 1f)
    }
}

@Composable
fun WaveSeek(seed: String, positionMs: Long, durationMs: Long, modifier: Modifier = Modifier, bars: Int = 64, onDrag: (Long?) -> Unit = {}, onSeek: (Long) -> Unit) {
    val shape = remember(seed, bars) { waveShape(seed, bars) }
    var drag by remember { mutableStateOf<Float?>(null) }
    val duration by rememberUpdatedState(durationMs)
    val seek by rememberUpdatedState(onSeek)
    val dragging by rememberUpdatedState(onDrag)
    val frac = drag ?: if (durationMs > 0) (positionMs.toFloat() / durationMs).coerceIn(0f, 1f) else 0f
    Canvas(
        modifier
            .semantics {
                contentDescription = "Seek, ${fmtTime(positionMs / 1000)} of ${fmtTime(durationMs / 1000)}"
                progressBarRangeInfo = ProgressBarRangeInfo(frac, 0f..1f)
                setProgress { seek((it * duration).toLong()); true }
            }
            .pointerInput(Unit) {
                awaitEachGesture {
                    val down = awaitFirstDown()
                    if (duration <= 0) return@awaitEachGesture
                    fun at(x: Float) = (x / size.width).coerceIn(0f, 1f)
                    fun moveTo(x: Float) { drag = at(x); dragging((at(x) * duration).toLong()) }
                    down.consume()
                    moveTo(down.position.x)
                    horizontalDrag(down.id) { it.consume(); moveTo(it.position.x) }
                    drag?.let { seek((it * duration).toLong()) }
                    drag = null
                    dragging(null)
                }
            },
    ) {
        val gap = 2.dp.toPx()
        val w = (size.width - gap * (bars - 1)) / bars
        shape.forEachIndexed { i, v ->
            val h = size.height * v
            drawRoundRect(if (i + .5f <= frac * bars) Hs.accent else Hs.bar, Offset(i * (w + gap), (size.height - h) / 2), Size(w, h), CornerRadius(w / 2))
        }
    }
}
