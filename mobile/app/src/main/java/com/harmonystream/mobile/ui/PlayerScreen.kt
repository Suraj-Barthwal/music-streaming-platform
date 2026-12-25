package com.harmonystream.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.basicMarquee
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.repeatOnLifecycle
import com.harmonystream.mobile.core.Track
import com.harmonystream.mobile.core.fmtTime
import com.harmonystream.mobile.playback.PlayerUi
import com.harmonystream.mobile.playback.Repeat
import kotlinx.coroutines.delay
import sh.calvin.reorderable.ReorderableItem
import sh.calvin.reorderable.rememberReorderableLazyListState

/** Current position, read four times a second and only while the screen is visible. */
@Composable
private fun positionMs(player: PlayerUi): Long {
    val app = LocalApp.current
    val owner = LocalLifecycleOwner.current
    var pos by remember { mutableLongStateOf(app.player.positionMs()) }
    LaunchedEffect(player.current?.videoId, player.playing, player.loading) {
        owner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                pos = app.player.positionMs()
                delay(250)
            }
        }
    }
    return pos
}

@Composable
private fun PlayPause(player: PlayerUi, size: Dp) {
    val app = LocalApp.current
    val label = if (player.playing || player.loading) "Pause" else "Play"
    Box(Modifier.size(size).clip(CircleShape).background(Hs.accent).clickable(onClickLabel = label) { app.player.togglePlay() }, Alignment.Center) {
        if (player.loading) Spinner(size * .45f, Hs.accentInk)
        else Icon(if (player.playing) Icons.Pause else Icons.Play, label, Modifier.size(size * .46f), Hs.accentInk)
    }
}

@Composable
fun MiniPlayer(onOpen: () -> Unit) {
    val app = LocalApp.current
    val player by app.player.state.collectAsStateWithLifecycle()
    val t = player.current ?: return
    val shape = RoundedCornerShape(28.dp)
    val banner = transitionBanner()
    Box(
        Modifier.padding(horizontal = 10.dp, vertical = 8.dp).fillMaxWidth().clip(shape)
            .background(Hs.hover)
            .background(Brush.linearGradient(listOf(Color.White.copy(.10f), Color.White.copy(.02f), Hs.accent.copy(.08f))))
            .border(1.dp, Color.White.copy(.14f), shape)
            .clickable(onClickLabel = "Open player", onClick = onOpen),
    ) {
        Column(Modifier.bannerBlur(banner).padding(start = 12.dp, end = 10.dp, top = 8.dp, bottom = 8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Artwork(t.thumbnail, Modifier.size(44.dp).clip(CircleShape))
                Column(Modifier.weight(1f).padding(start = 12.dp)) {
                    Text(t.title, style = Type.strong, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(player.error ?: t.artist, style = Type.sub, color = if (player.error != null) Hs.danger else Hs.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                LikeButton(t)
                PlayPause(player, 44.dp)
                IconBtn(Icons.Next, "Next", tint = Hs.text) { app.player.next() }
            }
            WaveSeek(t.videoId, positionMs(player), app.player.durationMs(), Modifier.fillMaxWidth().padding(end = 6.dp, top = 4.dp).height(18.dp), bars = 72) { app.player.seek(it) }
        }
        if (banner != null) TransitionBanner(banner, Modifier.matchParentSize())
    }
}

@Composable
fun NowPlaying(onClose: () -> Unit) {
    val app = LocalApp.current
    val player by app.player.state.collectAsStateWithLifecycle()
    val t = player.current ?: return
    var queue by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    var dragAt by remember { mutableStateOf<Long?>(null) }
    val pos = positionMs(player)
    val duration = app.player.durationMs()

    Column(
        Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color(0xFF12362B), Hs.bg), endY = 1400f))
            .pointerInput(Unit) {} // taps must not reach the page underneath
            .systemBarsPadding().padding(horizontal = 24.dp),
    ) {
        Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
            IconBtn(Icons.Down, "Close player", Modifier.offset(x = (-12).dp), Hs.text, onClick = onClose)
            Text(if (queue) "Queue" else "Now playing", style = Type.strong)
            IconBtn(Icons.Queue, if (queue) "Hide queue" else "Show queue", Modifier.offset(x = 12.dp), if (queue) Hs.accent else Hs.text) { queue = !queue }
        }
        if (queue) {
            QueueList(player, Modifier.weight(1f))
        } else {
            Box(Modifier.weight(1f).fillMaxWidth(), Alignment.Center) {
                // hqdefault is always available and sharper than the list thumbnail.
                // It is 4:3 with black bars above and below the 16:9 picture, so enlarge it until the bars are cut off.
                Box(Modifier.widthIn(max = 420.dp).fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(18.dp))) {
                    Artwork(t.thumbnail.replace("mqdefault", "hqdefault"), Modifier.fillMaxSize().scale(1.35f))
                }
            }
        }
        Row(Modifier.padding(top = 20.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(t.title, Modifier.basicMarquee(), style = Type.h2, maxLines = 1)
                Text(player.error ?: t.artist, style = Type.body, color = if (player.error != null) Hs.danger else Hs.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            LikeButton(t, 26.dp)
            IconBtn(Icons.More, "More options", Modifier.offset(x = 12.dp)) { menu = true }
        }
        WaveSeek(t.videoId, pos, duration, Modifier.fillMaxWidth().padding(top = 16.dp).height(48.dp), onDrag = { dragAt = it }) { app.player.seek(it) }
        Row(Modifier.fillMaxWidth().padding(top = 6.dp), Arrangement.SpaceBetween) {
            Text(fmtTime((dragAt ?: pos) / 1000), style = Type.time)
            Text(fmtTime(duration / 1000), style = Type.time)
        }
        Row(Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 24.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
            IconBtn(Icons.Shuffle, if (player.shuffle) "Shuffle is on" else "Shuffle is off", tint = if (player.shuffle) Hs.accent else Hs.muted) { app.player.toggleShuffle() }
            IconBtn(Icons.Prev, "Previous", tint = Hs.text, size = 32.dp) { app.player.prev() }
            PlayPause(player, 68.dp)
            IconBtn(Icons.Next, "Next", tint = Hs.text, size = 32.dp) { app.player.next() }
            IconBtn(if (player.repeat == Repeat.One) Icons.Repeat1 else Icons.Repeat, "Repeat: ${player.repeat.name.lowercase()}", tint = if (player.repeat != Repeat.Off) Hs.accent else Hs.muted) { app.player.cycleRepeat() }
        }
    }
    if (menu) TrackMenu(t) { menu = false }
}

@Composable
private fun QueueList(player: PlayerUi, modifier: Modifier) {
    val app = LocalApp.current
    // Dragging reorders this copy at once; the player gets one move when the finger lifts.
    var items by remember { mutableStateOf<List<Pair<String, Track>>>(emptyList()) }
    var dragFrom by remember { mutableIntStateOf(-1) }
    LaunchedEffect(player.queue) {
        val seen = HashMap<String, Int>()
        items = player.queue.map { t -> "${t.videoId}#${seen.merge(t.videoId, 1, Int::plus)}" to t }
    }
    val list = rememberLazyListState(initialFirstVisibleItemIndex = player.index.coerceAtLeast(0))
    val reorder = rememberReorderableLazyListState(list) { from, to -> items = items.toMutableList().apply { add(to.index, removeAt(from.index)) } }
    LazyColumn(modifier.fillMaxWidth(), list) {
        itemsIndexed(items, key = { _, it -> it.first }) { i, (key, t) ->
            ReorderableItem(reorder, key) { dragging ->
                val current = player.queue.getOrNull(player.index) === t
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(if (dragging) Hs.hover else Color.Transparent)
                        .clickable(onClickLabel = "Play") { app.player.jumpTo(i) }.padding(vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Artwork(t.thumbnail, Modifier.size(44.dp).clip(RoundedCornerShape(6.dp)))
                    Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                        Text(t.title, style = Type.strong, color = if (current) Hs.accent else Hs.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(t.artist, style = Type.sub, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    if (!current) IconBtn(Icons.Close, "Remove ${t.title} from queue", size = 18.dp) { app.player.remove(i) }
                    Icon(
                        Icons.Drag, "Drag to reorder ${t.title}",
                        Modifier.draggableHandle(
                            onDragStarted = { dragFrom = items.indexOfFirst { it.first == key } },
                            onDragStopped = {
                                val to = items.indexOfFirst { it.first == key }
                                if (dragFrom >= 0 && to >= 0 && to != dragFrom) app.player.move(dragFrom, to)
                                dragFrom = -1
                            },
                        ).size(48.dp).padding(13.dp),
                        Hs.muted,
                    )
                }
            }
        }
    }
}
