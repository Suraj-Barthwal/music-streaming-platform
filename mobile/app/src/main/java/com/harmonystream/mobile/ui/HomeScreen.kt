package com.harmonystream.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.harmonystream.mobile.core.MusicRules
import com.harmonystream.mobile.core.Shelf
import com.harmonystream.mobile.core.Track
import com.harmonystream.mobile.core.fmtTime
import com.harmonystream.mobile.data.AuthState
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull
import java.time.LocalTime

private fun greeting() = when (LocalTime.now().hour) {
    in 0..4 -> "Still up?"
    in 5..11 -> "Good morning"
    in 12..17 -> "Good afternoon"
    else -> "Good evening"
}

/** Kept for the life of the app process, so coming back to Home does not reload it. */
private object HomeCache {
    var user: String? = null
    var interests: List<String> = emptyList()
    var feed by mutableStateOf<List<Shelf>>(emptyList())
    var browse by mutableStateOf<List<Shelf>>(emptyList())
    var done by mutableStateOf(false)
}

@Composable
fun HomeScreen(nav: NavHostController, pad: PaddingValues) {
    val app = LocalApp.current
    val recent by app.library.recent.collectAsStateWithLifecycle()
    val playlists by app.library.playlists.collectAsStateWithLifecycle()
    val auth by app.auth.state.collectAsStateWithLifecycle()
    val user = (auth as? AuthState.SignedIn)?.user
    val interests = user?.interests.orEmpty()

    LaunchedEffect(user?.id, interests) {
        if (HomeCache.user == user?.id && HomeCache.interests == interests && HomeCache.done) return@LaunchedEffect
        HomeCache.interests = interests
        if (HomeCache.user != user?.id) { HomeCache.user = user?.id; HomeCache.feed = emptyList(); HomeCache.browse = emptyList() }
        HomeCache.done = false
        // Personal shelves need the likes and plays from Supabase; do not hold the page up for them.
        withTimeoutOrNull(4_000) { app.library.recent.first { it.isNotEmpty() } }
        val plays = app.library.recent.value
        val liked = app.library.likedTracks.value
        app.catalog.browse(MusicRules.topArtist(plays), interests).collect { HomeCache.browse = it }
        HomeCache.feed = app.catalog.feed(liked, plays)
        HomeCache.done = true
    }

    LazyColumn(Modifier.fillMaxSize().statusBarsPadding(), contentPadding = pad) {
        item {
            Row(Modifier.fillMaxWidth().padding(16.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
                Text(greeting(), style = Type.h1)
                Box(Modifier.size(48.dp).clip(CircleShape).semantics { contentDescription = "Account" }.clickable { nav.navigate("account") }, Alignment.Center) {
                    Box(Modifier.size(36.dp).background(Hs.accent, CircleShape), Alignment.Center) {
                        Text(user?.username?.take(1)?.uppercase().orEmpty(), style = Type.strong, color = Hs.accentInk)
                    }
                }
            }
        }
        item("import") { ImportCard { nav.navigate("spotify") } }
        item { QuickAccess(playlists.take(7).map { Triple(it.name, it.cover, "playlist/${it.id}") }, nav) }
        if (recent.isNotEmpty()) item("recent") { ShelfRow("Jump back in", recent.take(12)) }
        items(HomeCache.feed, { it.id }) { ShelfRow(it.title, it.tracks) }
        items(HomeCache.browse, { it.id }) { ShelfRow(it.title, it.tracks) }
        if (!HomeCache.done && HomeCache.browse.isEmpty()) items(2) { SkeletonShelf() }
        if (HomeCache.done && HomeCache.browse.isEmpty() && HomeCache.feed.isEmpty()) item { Empty("Couldn't load recommendations. Search for a song to get started.") }
    }
}

@Composable
private fun QuickAccess(playlists: List<Triple<String, String?, String>>, nav: NavHostController) {
    val tiles = listOf(Triple("Liked Songs", null, "liked")) + playlists
    Column(Modifier.padding(horizontal = 16.dp), Arrangement.spacedBy(8.dp)) {
        tiles.chunked(2).forEach { pair ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                pair.forEach { (name, cover, route) ->
                    Row(Modifier.weight(1f).height(56.dp).clip(RoundedCornerShape(8.dp)).background(Hs.elev).clickable { nav.navigate(route) }, verticalAlignment = Alignment.CenterVertically) {
                        if (route == "liked") Box(Modifier.size(56.dp).background(Hs.liked), Alignment.Center) { Icon(Icons.Heart, null, Modifier.size(24.dp), Hs.accentInk) }
                        else Artwork(cover, Modifier.size(56.dp))
                        Text(name, Modifier.padding(horizontal = 10.dp), style = Type.strong.copy(fontSize = 13.sp, lineHeight = 17.sp), maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                }
                if (pair.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun ShelfRow(title: String, tracks: List<Track>) = Column(Modifier.padding(top = 28.dp)) {
    Text(title, Modifier.padding(horizontal = 16.dp), style = Type.h2, maxLines = 1, overflow = TextOverflow.Ellipsis)
    LazyRow(Modifier.padding(top = 12.dp), contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        items(tracks, { it.videoId }) { Card(it) }
    }
}

@Composable
private fun Card(t: Track) {
    val app = LocalApp.current
    val player by app.player.state.collectAsStateWithLifecycle()
    val active = player.current?.videoId == t.videoId
    var menu by remember { mutableStateOf(false) }
    Column(
        Modifier.width(176.dp).clip(RoundedCornerShape(10.dp))
            .combinedClickable(onLongClickLabel = "More options", onLongClick = { menu = true }, onClickLabel = "Play") { if (active) app.player.togglePlay() else app.player.playRadio(t) },
    ) {
        Box(Modifier.fillMaxWidth().aspectRatio(16 / 9f).clip(RoundedCornerShape(8.dp))) {
            Artwork(t.thumbnail, Modifier.fillMaxSize())
            if (t.duration > 0) {
                Text(fmtTime(t.duration.toLong()), Modifier.align(Alignment.BottomStart).padding(6.dp).background(Color.Black.copy(.72f), RoundedCornerShape(4.dp)).padding(horizontal = 6.dp, vertical = 1.dp), style = Type.time, color = Hs.text)
            }
            if (active) {
                Box(Modifier.align(Alignment.BottomEnd).padding(6.dp).size(32.dp).background(Color.Black.copy(.72f), CircleShape), Alignment.Center) {
                    if (player.loading) Spinner(18.dp) else Equalizer(player.playing)
                }
            }
        }
        Text(t.title, Modifier.padding(top = 8.dp), style = Type.strong, color = if (active) Hs.accent else Hs.text, maxLines = 2, minLines = 2, overflow = TextOverflow.Ellipsis)
        Text(t.artist, Modifier.padding(bottom = 4.dp), style = Type.sub, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
    if (menu) TrackMenu(t) { menu = false }
}

@Composable
private fun SkeletonShelf() = Column(Modifier.padding(start = 16.dp, top = 28.dp)) {
    Box(Modifier.size(160.dp, 22.dp).background(Hs.elev, RoundedCornerShape(6.dp)))
    Row(Modifier.padding(top = 14.dp), Arrangement.spacedBy(14.dp)) {
        repeat(3) { Box(Modifier.requiredSize(176.dp, 160.dp).background(Hs.elev, RoundedCornerShape(8.dp))) }
    }
}
