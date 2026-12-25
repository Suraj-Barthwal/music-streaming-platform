package com.harmonystream.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.harmonystream.mobile.core.Tastes
import com.harmonystream.mobile.data.AuthState
import com.harmonystream.mobile.playback.PlayTiming
import com.harmonystream.mobile.yt.YtDlpUpdater.State
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

@Composable
fun AccountScreen(nav: NavHostController, pad: PaddingValues) {
    val app = LocalApp.current
    val auth by app.auth.state.collectAsStateWithLifecycle()
    val user = (auth as? AuthState.SignedIn)?.user
    val playlists by app.library.playlists.collectAsStateWithLifecycle()
    val liked by app.library.likedTracks.collectAsStateWithLifecycle()
    val job by app.importer.job.collectAsStateWithLifecycle()
    Column(Modifier.fillMaxSize().statusBarsPadding().verticalScroll(rememberScrollState()).padding(pad)) {
        IconBtn(Icons.Back, "Back", Modifier.padding(start = 4.dp), Hs.text) { nav.popBackStack() }
        Text("Account", Modifier.padding(horizontal = 16.dp), style = Type.h1)
        Panel {
            Box(Modifier.size(64.dp).background(Hs.accent, CircleShape), Alignment.Center) {
                Text(user?.username?.take(1)?.uppercase().orEmpty(), style = Type.h1.copy(fontSize = 26.sp), color = Hs.accentInk)
            }
            Fact("Username", user?.username.orEmpty())
            Fact("Email", user?.email.orEmpty())
            Fact("Playlists", playlists.size.toString())
            Fact("Liked songs", liked.size.toString())
            PillButton("Log out", quiet = true) { app.signOut() }
        }
        Panel {
            Text("Interests", style = Type.h2)
            val names = user?.interests.orEmpty().mapNotNull { Tastes.find(it)?.name }.joinToString()
            Text(names.ifEmpty { "Pick the music you like and Home will show more of it." }, style = if (names.isEmpty()) Type.sub else Type.body, maxLines = 3, overflow = TextOverflow.Ellipsis)
            PillButton("Edit interests", quiet = true) { nav.navigate("interests") }
        }
        Panel {
            Text("Move from Spotify", style = Type.h2)
            Text("Bring your playlists and Liked Songs to HarmonyStream.", style = Type.sub)
            PillButton(if (job == null) "Import from Spotify" else "Open the import", quiet = true) { nav.navigate("spotify") }
        }
        PlaybackPanel()
        YtDlpPanel()
    }
}

@Composable
private fun PlaybackPanel() {
    val app = LocalApp.current
    val crossfade by app.crossfade.collectAsStateWithLifecycle()
    val banner by app.banner.collectAsStateWithLifecycle()
    val shown = if (crossfade == 0) "Off" else "$crossfade s"
    Panel {
        Text("Playback", style = Type.h2)
        Fact("Crossfade", shown)
        Slider(
            crossfade.toFloat(), { app.setCrossfade(it.roundToInt()) },
            Modifier.semantics { contentDescription = "Crossfade"; stateDescription = shown },
            valueRange = 0f..12f, steps = 11,
            colors = SliderDefaults.colors(inactiveTrackColor = Hs.bar, activeTickColor = Color.Transparent, inactiveTickColor = Color.Transparent),
        )
        Toggle("Show the song title banner when the song changes", banner, app::setBanner)
        Text("Blends the end of a song into the next one. It only applies when a song finishes on its own; skipping cuts straight to the next song. Saved on this phone.", style = Type.sub)
    }
}

@Composable
private fun Toggle(label: String, on: Boolean, onChange: (Boolean) -> Unit) = Row(
    Modifier.fillMaxWidth().toggleable(on, role = Role.Switch, onValueChange = onChange).padding(vertical = 4.dp),
    Arrangement.spacedBy(16.dp), Alignment.CenterVertically,
) {
    Text(label, Modifier.weight(1f), style = Type.strong)
    Switch(on, null)
}

@Composable
private fun YtDlpPanel() {
    val app = LocalApp.current
    val version by app.yt.version.collectAsStateWithLifecycle()
    val state by app.updater.state.collectAsStateWithLifecycle()
    val last by PlayTiming.lastMs.collectAsStateWithLifecycle()
    var auto by remember { mutableStateOf(app.autoUpdate) }
    val busy = state is State.Checking || state is State.Downloading
    Panel {
        Text("Music engine", style = Type.h2)
        Text("HarmonyStream finds songs with yt-dlp, running on this phone. YouTube changes often, so keep it up to date.", style = Type.sub)
        Fact("yt-dlp", version ?: "Starting…")
        Fact("Last song started in", last?.let { "%.1f s".format(it / 1000f) } ?: "–")
        Toggle("Update automatically", auto) { auto = it; app.autoUpdate = it }
        when (val s = state) {
            is State.Downloading -> Text("Downloading ${s.version}…", style = Type.sub)
            is State.Done -> Text(s.message, style = Type.sub, color = Hs.accent)
            is State.Failed -> Text(s.message, style = Type.sub, color = Hs.danger)
            else -> Unit
        }
        PillButton(if (busy) "Checking…" else "Check for updates", enabled = !busy && version != null, quiet = true) { app.scope.launch { app.updater.update(app.yt) } }
    }
}

@Composable
private fun Panel(content: @Composable ColumnScope.() -> Unit) =
    Column(Modifier.padding(16.dp).fillMaxWidth().background(Hs.panel, RoundedCornerShape(16.dp)).padding(20.dp), Arrangement.spacedBy(12.dp), content = content)

@Composable
private fun Fact(name: String, value: String) = Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
    Text(name, style = Type.body, color = Hs.muted)
    Text(value, Modifier.padding(start = 16.dp), style = Type.strong)
}
