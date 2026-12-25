package com.harmonystream.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import com.harmonystream.mobile.core.Track
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

private sealed interface Results {
    data object Idle : Results
    data object Loading : Results
    data object Failed : Results
    data class Found(val tracks: List<Track>) : Results
}

@Composable
fun SearchScreen(pad: PaddingValues) {
    val app = LocalApp.current
    val focus = LocalFocusManager.current
    var text by rememberSaveable { mutableStateOf("") }
    var retry by remember { mutableIntStateOf(0) }
    var results by remember { mutableStateOf<Results>(Results.Idle) }
    val q = text.trim()

    // Searches as you type. A new letter cancels this effect, which also stops the search that is under way.
    LaunchedEffect(q, retry) {
        if (q.length < 2) { results = Results.Idle; return@LaunchedEffect }
        delay(350)
        if (results !is Results.Found) results = Results.Loading
        val found = try {
            app.catalog.search(q)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            results = Results.Failed
            return@LaunchedEffect
        }
        results = Results.Found(found)
        delay(400) // still looking at these results: get the likeliest picks ready, as the web server does
        app.resolver.prefetch(found.take(2).map { it.videoId })
    }

    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        Row(
            Modifier.padding(16.dp).fillMaxWidth().height(50.dp).background(Hs.elev, CircleShape).padding(start = 18.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Search, null, Modifier.size(20.dp), Hs.muted)
            Box(Modifier.weight(1f).padding(start = 12.dp), Alignment.CenterStart) {
                if (text.isEmpty()) Text("What do you want to play?", style = Type.body, color = Hs.muted)
                BasicTextField(
                    text, { text = it.take(100) }, Modifier.fillMaxWidth().semantics { contentDescription = "Search songs and artists" },
                    textStyle = Type.body, singleLine = true, cursorBrush = SolidColor(Hs.accent),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search), keyboardActions = KeyboardActions { focus.clearFocus() },
                )
            }
            if (text.isNotEmpty()) IconBtn(Icons.Close, "Clear search", size = 18.dp) { text = "" }
        }
        when (val r = results) {
            Results.Idle -> Empty("Search for songs, artists or albums.")
            Results.Loading -> Box(Modifier.fillMaxWidth().padding(48.dp), Alignment.Center) { Spinner(28.dp) }
            Results.Failed -> Column {
                Empty("Search is unavailable right now. Check your connection and try again.")
                PillButton("Try again", Modifier.padding(horizontal = 16.dp), quiet = true) { retry++ }
            }
            is Results.Found -> if (r.tracks.isEmpty()) Empty("No songs found for “$q”. Try a different spelling.") else {
                LazyColumn(Modifier.fillMaxSize().imePadding(), contentPadding = pad) {
                    items(r.tracks, { it.videoId }) { t -> TrackRow(t, onPlay = { focus.clearFocus(); app.player.playRadio(t) }) }
                }
            }
        }
    }
}
