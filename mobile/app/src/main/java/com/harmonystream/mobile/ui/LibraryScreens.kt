package com.harmonystream.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.harmonystream.mobile.core.PlaylistDetail
import com.harmonystream.mobile.core.Track
import com.harmonystream.mobile.core.songs
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private fun size(bytes: Long) = if (bytes >= 1_000_000_000) "%.1f GB".format(bytes / 1e9) else "${maxOf(1, Math.round(bytes / 1e6))} MB"

@Composable
fun LibraryScreen(nav: NavHostController, pad: PaddingValues) {
    val app = LocalApp.current
    val scope = rememberCoroutineScope()
    val playlists by app.library.playlists.collectAsStateWithLifecycle()
    val liked by app.library.likedTracks.collectAsStateWithLifecycle()
    val offline by app.offline.items.collectAsStateWithLifecycle()
    val failed by app.library.failed.collectAsStateWithLifecycle()
    var naming by remember { mutableStateOf(false) }
    LazyColumn(Modifier.fillMaxSize().statusBarsPadding(), contentPadding = pad) {
        item {
            Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 16.dp, bottom = 8.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
                Text("Your Library", style = Type.h1)
                IconBtn(Icons.Plus, "Create playlist", tint = Hs.text) { naming = true }
            }
        }
        if (failed) item {
            Column {
                Empty("Couldn't load your library. Downloaded songs still play.")
                PillButton("Try again", Modifier.padding(start = 16.dp, bottom = 12.dp), quiet = true) { app.library.load() }
            }
        }
        item { LibraryRow("Liked Songs", songs(liked.size), { nav.navigate("liked") }) { IconTile(Icons.Heart, Hs.liked) } }
        item { LibraryRow("Offline", "${songs(offline.size)} on this phone", { nav.navigate("offline") }) { IconTile(Icons.Download, SolidColor(Hs.hover)) } }
        items(playlists, { it.id }) { p ->
            LibraryRow(p.name, "Playlist · ${songs(p.trackCount)}", { nav.navigate("playlist/${p.id}") }) { Artwork(p.cover, Modifier.fillMaxSize()) }
        }
        if (playlists.isEmpty() && !failed) item { Empty("Create your first playlist with the + button.") }
    }
    if (naming) NameDialog("New playlist", "My playlist #${playlists.size + 1}", "Create", { naming = false }) { name ->
        naming = false
        scope.launch { app.library.createPlaylist(name)?.let { nav.navigate("playlist/${it.id}") } }
    }
}

@Composable
private fun IconTile(icon: ImageVector, brush: Brush) = Box(Modifier.fillMaxSize().background(brush), Alignment.Center) {
    Icon(icon, null, Modifier.fillMaxSize(.42f), if (brush === Hs.liked) Hs.accentInk else Hs.muted)
}

@Composable
private fun LibraryRow(title: String, sub: String, onClick: () -> Unit, art: @Composable () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(56.dp).clip(RoundedCornerShape(6.dp))) { art() }
        Column(Modifier.padding(start = 14.dp)) {
            Text(title, style = Type.strong, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(sub, style = Type.sub)
        }
    }
}

/** Header shared by Liked, Offline and playlists: artwork, title, count, then actions. */
@Composable
private fun Hero(nav: NavHostController, kind: String, title: String, sub: String, art: @Composable () -> Unit, actions: @Composable RowScope.() -> Unit) = Column {
    IconBtn(Icons.Back, "Back", Modifier.padding(start = 4.dp), Hs.text) { nav.popBackStack() }
    Row(Modifier.padding(horizontal = 16.dp), Arrangement.spacedBy(16.dp), Alignment.Bottom) {
        Box(Modifier.size(120.dp).clip(RoundedCornerShape(10.dp))) { art() }
        Column(Modifier.weight(1f)) {
            Text(kind, style = Type.strong, color = Hs.muted)
            Text(title, Modifier.padding(vertical = 4.dp), style = Type.h1, maxLines = 3, overflow = TextOverflow.Ellipsis)
            Text(sub, style = Type.sub)
        }
    }
    Row(Modifier.padding(16.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically, actions)
}

private fun LazyListScope.tracks(tracks: List<Track>, empty: String, play: (Int) -> Unit, remove: ((Track) -> Unit)? = null) {
    if (tracks.isEmpty()) item { Empty(empty) }
    itemsIndexed(tracks, { _, t -> t.videoId }) { i, t -> TrackRow(t, { play(i) }, Modifier.animateItem(), remove?.let { { it(t) } }) }
}

@Composable
fun LikedScreen(nav: NavHostController, pad: PaddingValues) {
    val app = LocalApp.current
    val tracks by app.library.likedTracks.collectAsStateWithLifecycle()
    LazyColumn(Modifier.fillMaxSize().statusBarsPadding(), contentPadding = pad) {
        item {
            Hero(nav, "Playlist", "Liked Songs", songs(tracks.size), { IconTile(Icons.Heart, Hs.liked) }) {
                if (tracks.isNotEmpty()) {
                    BigPlay("Play all liked songs") { app.player.playQueue(tracks) }
                    IconBtn(Icons.Download, "Download all") { app.offline.download(tracks) }
                }
            }
        }
        tracks(tracks, "Songs you like will show up here. Tap the heart on any track.", { app.player.playQueue(tracks, it) })
    }
}

@Composable
fun OfflineScreen(nav: NavHostController, pad: PaddingValues) {
    val app = LocalApp.current
    val items by app.offline.items.collectAsStateWithLifecycle()
    val busy by app.offline.progress.collectAsStateWithLifecycle()
    val tracks = remember(items) { items.map { it.track } }
    var confirm by remember { mutableStateOf(false) }
    LazyColumn(Modifier.fillMaxSize().statusBarsPadding(), contentPadding = pad) {
        item {
            Hero(nav, "On this phone", "Offline", "${songs(tracks.size)} · ${size(items.sumOf { it.size })}", { IconTile(Icons.Download, SolidColor(Hs.elev)) }) {
                if (tracks.isNotEmpty()) {
                    BigPlay("Play offline songs") { app.player.playQueue(tracks) }
                    PillButton("Remove all", quiet = true) { confirm = true }
                }
            }
        }
        if (busy.isNotEmpty()) item { Text("Downloading ${songs(busy.size)}…", Modifier.padding(horizontal = 16.dp, vertical = 8.dp), style = Type.strong, color = Hs.accent) }
        tracks(tracks, "Nothing downloaded yet. Use Download in a song's menu, or on a playlist.", { app.player.playQueue(tracks, it) })
    }
    if (confirm) ConfirmDialog("Remove all downloads?", "The songs stay in your library, but you'll need internet to play them.", "Remove all", { confirm = false }) { app.offline.clear() }
}

@Composable
fun PlaylistScreen(nav: NavHostController, id: Long, pad: PaddingValues) {
    val app = LocalApp.current
    val scope = rememberCoroutineScope()
    var pl by remember { mutableStateOf<PlaylistDetail?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }
    var renaming by remember { mutableStateOf(false) }
    var deleting by remember { mutableStateOf(false) }

    LaunchedEffect(id) {
        try {
            pl = app.library.repo.playlist(id)
            if (pl == null) problem = "This playlist doesn't exist or you don't have access to it."
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            problem = "Couldn't load this playlist. Check your connection and try again."
        }
    }

    val p = pl
    LazyColumn(Modifier.fillMaxSize().statusBarsPadding(), contentPadding = pad) {
        if (p == null) {
            item { IconBtn(Icons.Back, "Back", Modifier.padding(start = 4.dp), Hs.text) { nav.popBackStack() } }
            item { problem?.let { Empty(it) } ?: Box(Modifier.fillMaxWidth().padding(48.dp), Alignment.Center) { Spinner(28.dp) } }
            return@LazyColumn
        }
        item {
            Hero(nav, "Playlist", p.name, songs(p.tracks.size), { Artwork(p.tracks.firstOrNull()?.thumbnail, Modifier.fillMaxSize()) }) {
                if (p.tracks.isNotEmpty()) {
                    BigPlay("Play playlist") { app.player.playQueue(p.tracks) }
                    IconBtn(Icons.Download, "Download all") { app.offline.download(p.tracks) }
                }
                IconBtn(Icons.Edit, "Rename playlist") { renaming = true }
                IconBtn(Icons.Trash, "Delete playlist") { deleting = true }
            }
        }
        tracks(p.tracks, "This playlist is empty. Search for songs and use Add to playlist in their menu.", { app.player.playQueue(p.tracks, it) }) { t ->
            scope.launch { if (app.library.removeFrom(id, t.videoId)) pl = pl?.let { it.copy(tracks = it.tracks - t) } }
        }
    }
    if (p != null && renaming) NameDialog("Rename playlist", p.name, "Save", { renaming = false }) { name ->
        renaming = false
        scope.launch { if (app.library.rename(id, name)) pl = pl?.copy(name = name) }
    }
    if (p != null && deleting) ConfirmDialog("Delete “${p.name}”?", "This can't be undone.", "Delete", { deleting = false }) {
        scope.launch { if (app.library.delete(id)) nav.popBackStack() }
    }
}
