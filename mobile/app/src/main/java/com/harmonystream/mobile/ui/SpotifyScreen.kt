package com.harmonystream.mobile.ui

import android.content.ActivityNotFoundException
import android.content.Intent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.harmonystream.mobile.core.Track
import com.harmonystream.mobile.core.fmtTime
import com.harmonystream.mobile.core.songs
import com.harmonystream.mobile.spotify.ConnectActivity
import com.harmonystream.mobile.spotify.ExportPage
import com.harmonystream.mobile.spotify.Found
import com.harmonystream.mobile.spotify.ImportJob
import com.harmonystream.mobile.spotify.Matcher
import com.harmonystream.mobile.spotify.Phase
import com.harmonystream.mobile.spotify.Song
import com.harmonystream.mobile.spotify.SpotifyImport
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * Move from Spotify: explain and connect, choose playlists, watch the import, fix what it could not find.
 * [setup] is true during the first-time setup, where starting an import or skipping both lead on to Home through [onLeave].
 */
@Composable
fun SpotifyPage(setup: Boolean, pad: PaddingValues, onBack: () -> Unit, onLeave: () -> Unit) {
    val app = LocalApp.current
    val job by app.importer.job.collectAsStateWithLifecycle()
    val reading by app.importer.reading.collectAsStateWithLifecycle()
    Column(Modifier.fillMaxSize().statusBarsPadding().padding(pad)) {
        IconBtn(Icons.Back, "Back", Modifier.padding(start = 4.dp), Hs.text, onClick = onBack)
        val j = job
        when {
            reading -> Column(Modifier.fillMaxSize(), Arrangement.spacedBy(16.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) { Spinner(32.dp); Text("Reading your playlists…", style = Type.strong) }
            j == null -> Intro(onLeave)
            j.phase == Phase.CHOOSING -> Choose(j, if (setup) onLeave else null) {
                app.importer.start()
                if (setup) { app.toast("Importing in the background"); onLeave() }
            }
            else -> Progress(j, if (setup) onLeave else null)
        }
    }
}

@Composable
private fun Title(text: String, sub: String) {
    Text(text, Modifier.semantics { heading() }, style = Type.h1)
    Text(sub, Modifier.padding(top = 8.dp, bottom = 18.dp), style = Type.body, color = Hs.muted)
}

@Composable
private fun ColumnScope.Intro(onSkip: () -> Unit) {
    val app = LocalApp.current
    val context = LocalContext.current
    val problem by app.importer.problem.collectAsStateWithLifecycle()
    var other by rememberSaveable { mutableStateOf(false) }
    // "*/*" because phones disagree about what kind of file a CSV is.
    val file = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> if (uri != null) app.importer.open(uri) }
    Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp)) {
        Title("Move from Spotify", "Bring your playlists and Liked Songs with you. It takes a few taps.")
        problem?.let { Text(it, Modifier.padding(bottom = 16.dp).fillMaxWidth().background(Hs.elev, RoundedCornerShape(12.dp)).padding(16.dp).semantics { liveRegion = LiveRegionMode.Polite }, style = Type.body, color = Hs.danger) }
        Step("1", "Log in on Spotify's own page")
        Step("2", "Tap Export All")
        Step("3", "Choose what to import")
        Spacer(Modifier.height(8.dp))
        HowItWorks()
        AnimatedVisibility(other) {
            Column(Modifier.padding(top = 16.dp).fillMaxWidth().background(Hs.panel, RoundedCornerShape(16.dp)).padding(18.dp), Arrangement.spacedBy(10.dp)) {
                Text("Use your browser or a file", style = Type.strong)
                Text("Open exportify.app, log in and tap Export All. Then come back and choose the downloaded file, or share it to HarmonyStream.", style = Type.sub)
                PillButton("1. Open exportify.app", Modifier.fillMaxWidth(), quiet = true) {
                    try { context.startActivity(Intent(Intent.ACTION_VIEW, ExportPage.EXPORTIFY.toUri())) } catch (e: ActivityNotFoundException) { app.toast("No browser found on this phone") }
                }
                PillButton("2. Choose the file", Modifier.fillMaxWidth(), quiet = true) {
                    try { file.launch(arrayOf("*/*")) } catch (e: ActivityNotFoundException) { app.toast("No file picker found on this phone") }
                }
                Text("Works with Exportify's ZIP or CSV, Spotify's own data download, and any CSV with title and artist columns.", style = Type.sub)
            }
        }
        Spacer(Modifier.height(16.dp))
    }
    Column(Modifier.padding(horizontal = 16.dp).padding(top = 8.dp), Arrangement.spacedBy(8.dp), Alignment.CenterHorizontally) {
        PillButton("Connect in the app", Modifier.fillMaxWidth()) { app.importer.problem.value = null; context.startActivity(Intent(context, ConnectActivity::class.java)) }
        if (!other) PillButton("Use my browser or a file", Modifier.fillMaxWidth(), quiet = true) { other = true }
        TextButton("Skip for now", onClick = onSkip)
        Text("You can do this later from Account.", Modifier.offset(y = (-10).dp), style = Type.sub)
    }
}

@Composable
private fun Step(number: String, text: String) = Row(Modifier.padding(vertical = 7.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
    Box(Modifier.size(30.dp).background(Hs.elev, CircleShape), Alignment.Center) { Text(number, style = Type.strong, color = Hs.accent) }
    Text(text, style = Type.strong)
}

@Composable
private fun HowItWorks() {
    var open by rememberSaveable { mutableStateOf(false) }
    val turn by animateFloatAsState(if (open) 180f else 0f, label = "arrow")
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Hs.panel)) {
        Row(
            Modifier.fillMaxWidth().clickable(onClickLabel = if (open) "Collapse" else "Expand") { open = !open }.semantics { stateDescription = if (open) "Expanded" else "Collapsed" }.padding(18.dp),
            Arrangement.SpaceBetween, Alignment.CenterVertically,
        ) {
            Text("How this works", style = Type.strong)
            Icon(Icons.Down, null, Modifier.size(20.dp).rotate(turn), Hs.muted)
        }
        AnimatedVisibility(open) {
            Column(Modifier.padding(start = 18.dp, end = 18.dp, bottom = 18.dp), Arrangement.spacedBy(10.dp)) {
                listOf(
                    "Exportify is a third-party service. It isn't made by or connected to HarmonyStream or Spotify.",
                    "You log in on Spotify's own page. HarmonyStream never reads or stores your password.",
                    "Exportify gets permission to read your playlists and Liked Songs.",
                    "HarmonyStream uses only song names, artists, albums and lengths to find the same songs on YouTube. It saves the playlists to your HarmonyStream account.",
                    "Some songs may be missing or match a different version.",
                    "You can remove Exportify's access any time in your Spotify account settings.",
                    "“Continue with Google” may not work inside the app. If so, use the browser option.",
                ).forEach { Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) { Text("•", style = Type.body, color = Hs.accent); Text(it, style = Type.body) } }
            }
        }
    }
}

@Composable
private fun ColumnScope.Choose(j: ImportJob, onSkip: (() -> Unit)?, onStart: () -> Unit) {
    val app = LocalApp.current
    val all = j.lists.all { it.chosen }
    LazyColumn(Modifier.weight(1f)) {
        item {
            Column(Modifier.padding(horizontal = 16.dp)) {
                Title("Choose what to import", "Songs are matched in the background. You can keep listening.")
                Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) {
                    Text(songs(j.total) + " selected", style = Type.sub)
                    TextButton(if (all) "Clear all" else "Select all", Modifier.offset(x = 16.dp)) { app.importer.chooseAll(!all) }
                }
            }
        }
        itemsIndexed(j.lists) { i, l ->
            Row(
                Modifier.fillMaxWidth().toggleable(l.chosen, role = Role.Checkbox) { app.importer.choose(i, it) }.padding(horizontal = 16.dp, vertical = 9.dp),
                Arrangement.spacedBy(14.dp), Alignment.CenterVertically,
            ) {
                Box(Modifier.size(48.dp).clip(RoundedCornerShape(8.dp)).then(if (l.liked) Modifier.background(Hs.liked) else Modifier.background(Hs.elev)), Alignment.Center) {
                    Icon(if (l.liked) Icons.Heart else Icons.Library, null, Modifier.size(20.dp), if (l.liked) Hs.accentInk else Hs.muted)
                }
                Column(Modifier.weight(1f)) {
                    Text(l.name, style = Type.strong, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(songs(l.songs.size), style = Type.sub)
                }
                Box(Modifier.size(26.dp).clip(CircleShape).background(if (l.chosen) Hs.accent else Hs.bg).border(1.5.dp, if (l.chosen) Hs.accent else Hs.line, CircleShape), Alignment.Center) {
                    if (l.chosen) Icon(Icons.Check, null, Modifier.size(16.dp), Hs.accentInk)
                }
            }
        }
    }
    Column(Modifier.padding(horizontal = 16.dp).padding(top = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        PillButton("Import", Modifier.fillMaxWidth(), enabled = j.total > 0, onClick = onStart)
        TextButton(if (onSkip != null) "Skip for now" else "Cancel") { app.importer.close(); onSkip?.invoke() }
    }
}

@Composable
private fun ColumnScope.Progress(j: ImportJob, onContinue: (() -> Unit)?) {
    val app = LocalApp.current
    val waiting by app.importer.waiting.collectAsStateWithLifecycle()
    var fixing by remember { mutableStateOf<Song?>(null) }
    val check = if (j.phase == Phase.DONE) j.toCheck() else emptyList()
    LazyColumn(Modifier.weight(1f)) {
        item {
            Column(Modifier.padding(horizontal = 16.dp)) {
                when (j.phase) {
                    Phase.DONE -> {
                        Title("Import finished", SpotifyImport.summary(j) + ". Your playlists are in Your Library.")
                        if (check.isNotEmpty()) {
                            Text("Check these", style = Type.h2)
                            Text("Songs that weren't found, or that may be a different version.", Modifier.padding(top = 4.dp, bottom = 10.dp), style = Type.sub)
                        }
                    }
                    else -> {
                        Title(if (j.phase == Phase.PAUSED) "Import paused" else "Importing", if (j.phase == Phase.PAUSED) "Nothing is lost. Carry on whenever you like." else "You can leave this page and keep listening.")
                        LinearProgressIndicator({ j.looked / maxOf(1f, j.total.toFloat()) }, Modifier.fillMaxWidth().height(8.dp).clip(CircleShape), color = Hs.accent, trackColor = Hs.elev)
                        Text(waiting ?: "${j.looked} of ${songs(j.total)}", Modifier.padding(top = 10.dp, bottom = 18.dp).semantics { liveRegion = LiveRegionMode.Polite }, style = Type.sub, color = if (waiting != null) Hs.danger else Hs.muted)
                    }
                }
            }
        }
        if (j.phase == Phase.DONE) items(check, { it.first.key }) { (s, f) -> CheckRow(s, f, { app.importer.keep(s) }) { fixing = s } }
        else items(j.lists.filter { it.chosen }) { l ->
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                Text(l.name, Modifier.weight(1f), style = Type.strong, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (l.done) Icon(Icons.Check, "Done", Modifier.size(18.dp), Hs.accent) else Text(songs(l.songs.size), style = Type.sub)
            }
        }
    }
    Column(Modifier.padding(horizontal = 16.dp).padding(top = 8.dp), Arrangement.spacedBy(8.dp), Alignment.CenterHorizontally) {
        when (j.phase) {
            Phase.RUNNING -> PillButton("Pause", Modifier.fillMaxWidth(), quiet = true) { app.importer.pause() }
            Phase.PAUSED -> {
                PillButton("Carry on", Modifier.fillMaxWidth()) { app.importer.start() }
                TextButton("Stop importing") { app.importer.close() }
            }
            else -> PillButton("Import something else", Modifier.fillMaxWidth(), quiet = true) { app.importer.close() }
        }
        if (onContinue != null) PillButton("Continue", Modifier.fillMaxWidth(), onClick = onContinue)
    }
    fixing?.let { s -> FixSheet(s) { fixing = null } }
}

@Composable
private fun CheckRow(s: Song, f: Found, onKeep: () -> Unit, onFix: () -> Unit) = Column(Modifier.padding(horizontal = 16.dp, vertical = 6.dp).fillMaxWidth().background(Hs.panel, RoundedCornerShape(14.dp)).padding(14.dp)) {
    val app = LocalApp.current
    Text(s.title, style = Type.strong, maxLines = 1, overflow = TextOverflow.Ellipsis)
    Text(describe(s), style = Type.sub, maxLines = 1, overflow = TextOverflow.Ellipsis)
    val t = f.track
    if (t != null) Row(
        Modifier.padding(top = 10.dp).fillMaxWidth().clip(RoundedCornerShape(8.dp)).clickable(onClickLabel = "Play") { app.player.playQueue(listOf(t)) },
        Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
    ) {
        Artwork(t.thumbnail, Modifier.size(44.dp).clip(RoundedCornerShape(6.dp)))
        Column(Modifier.weight(1f)) {
            Text(t.title, style = Type.body, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text("${t.artist} · ${fmtTime(t.duration.toLong())}", style = Type.sub, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    } else Text("Not found", Modifier.padding(top = 8.dp), style = Type.sub, color = Hs.danger)
    Row(Modifier.padding(top = 10.dp), Arrangement.spacedBy(8.dp)) {
        if (t != null) PillButton("Keep it", quiet = true, onClick = onKeep)
        PillButton(if (t != null) "Change" else "Find it", quiet = true, onClick = onFix)
    }
}

private fun describe(s: Song) = listOf(s.artists.joinToString(", "), if (s.ms > 0) fmtTime(s.ms / 1000) else "").filter { it.isNotEmpty() }.joinToString(" · ")

@Composable
private fun FixSheet(s: Song, onClose: () -> Unit) {
    val app = LocalApp.current
    var text by remember { mutableStateOf(Matcher.queries(s).first()) }
    var asked by remember { mutableStateOf(text) }
    var found by remember { mutableStateOf<List<Track>?>(null) }
    var saving by remember { mutableStateOf(false) }
    LaunchedEffect(asked) {
        found = null
        found = try { app.catalog.search(asked) } catch (e: CancellationException) { throw e } catch (e: Exception) { app.toast("Search failed. Check your connection."); emptyList() }
    }
    Sheet(onClose) {
        Column(Modifier.padding(horizontal = 20.dp)) {
            Text("Find “${s.title}”", style = Type.h2, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(describe(s), Modifier.padding(bottom = 12.dp), style = Type.sub)
            Field("Search", text, { text = it }, ime = androidx.compose.ui.text.input.ImeAction.Search, onDone = { if (text.isNotBlank()) asked = text })
        }
        val list = found
        if (list == null) Box(Modifier.fillMaxWidth().height(220.dp), Alignment.Center) { Spinner(28.dp) }
        else LazyColumn(Modifier.heightIn(max = 420.dp).padding(top = 8.dp)) {
            if (list.isEmpty()) item { Empty("Nothing found. Try other words.", Modifier.padding(horizontal = 4.dp)) }
            items(list, { it.videoId }) { t ->
                Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 12.dp, top = 6.dp, bottom = 6.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                    Row(Modifier.weight(1f).clip(RoundedCornerShape(8.dp)).clickable(onClickLabel = "Play") { app.player.playQueue(listOf(t)) }, Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                        Artwork(t.thumbnail, Modifier.size(48.dp).clip(RoundedCornerShape(6.dp)))
                        Column(Modifier.weight(1f)) {
                            Text(t.title, style = Type.strong, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Text("${t.artist} · ${fmtTime(t.duration.toLong())}", style = Type.sub, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                    PillButton("Use", enabled = !saving) {
                        saving = true
                        app.scope.launch { if (app.importer.fix(s, t)) onClose(); saving = false }
                    }
                }
            }
        }
    }
}

/** On Home while an import runs, and afterwards until its report has been opened. */
@Composable
fun ImportCard(onOpen: () -> Unit) {
    val app = LocalApp.current
    val job by app.importer.job.collectAsStateWithLifecycle()
    val waiting by app.importer.waiting.collectAsStateWithLifecycle()
    val j = job?.takeIf { it.phase != Phase.DONE || it.toCheck().isNotEmpty() } ?: return
    Row(Modifier.padding(horizontal = 16.dp).padding(bottom = 16.dp).fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Hs.panel).clickable(onClick = onOpen).padding(16.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
        Icon(Icons.Library, null, Modifier.size(22.dp), Hs.accent)
        Column(Modifier.weight(1f), Arrangement.spacedBy(6.dp)) {
            Text(when (j.phase) {
                Phase.CHOOSING -> "Your Spotify playlists are ready"
                Phase.RUNNING -> "Importing from Spotify"
                Phase.PAUSED -> "Spotify import paused"
                Phase.DONE -> "Spotify import finished"
            }, style = Type.strong)
            if (j.phase == Phase.RUNNING) LinearProgressIndicator({ j.looked / maxOf(1f, j.total.toFloat()) }, Modifier.fillMaxWidth().height(4.dp).clip(CircleShape), color = Hs.accent, trackColor = Hs.hover)
            Text(when (j.phase) {
                Phase.CHOOSING -> "Choose what to import"
                Phase.DONE -> "${SpotifyImport.summary(j)}. Tap to check the rest."
                else -> waiting ?: "${j.looked} of ${songs(j.total)}"
            }, style = Type.sub)
        }
        Icon(Icons.Down, null, Modifier.size(18.dp).rotate(-90f), Hs.muted)
    }
}
