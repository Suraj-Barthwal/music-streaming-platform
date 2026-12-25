@file:OptIn(ExperimentalLayoutApi::class, ExperimentalSharedTransitionApi::class, ExperimentalFoundationApi::class)

package com.harmonystream.mobile.ui

import androidx.activity.compose.BackHandler
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.animateBounds
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.LookaheadScope
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.harmonystream.mobile.core.Tastes
import com.harmonystream.mobile.core.Tastes.Group
import com.harmonystream.mobile.core.Tastes.Taste
import kotlinx.coroutines.launch

/**
 * What the user likes to listen to. The first page of the setup, and Account > Edit interests.
 * [onDone] gets the picks, or null when skipped. [onSpotify] also gets them, to move on to the Spotify page.
 */
@Composable
fun InterestsPage(action: String, onDone: (List<String>?) -> Unit, onSpotify: (List<String>) -> Unit) {
    val app = LocalApp.current
    val focus = LocalFocusManager.current
    var board by remember { mutableStateOf(Tastes.board(app.auth.draft ?: app.auth.user?.interests.orEmpty())) }
    var text by rememberSaveable { mutableStateOf("") }
    val searching = text.isNotBlank()
    val strip = rememberLazyListState()
    // Picks stay where they are in the row, so slide along to what is new after them.
    LaunchedEffect(board.suggested) { strip.animateScrollToItem(maxOf(0, board.suggested.indexOfLast { it in board.picked })) }
    fun toggle(id: String, from: Group? = null) {
        val next = board.toggle(id, from)
        if (next === board) app.toast("That's plenty to go on. Remove one to add another.")
        board = next
        app.auth.draft = next.picked
    }
    BackHandler(searching) { text = ""; focus.clearFocus() }

    Box(Modifier.fillMaxSize().statusBarsPadding().imePadding()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 168.dp)) {
            item("title") {
                Column(Modifier.padding(horizontal = 16.dp).padding(top = 20.dp, bottom = 8.dp)) {
                    Icon(Icons.Logo, null, Modifier.size(32.dp), Hs.accent)
                    Text("What do you like to listen to?", Modifier.padding(top = 12.dp).semantics { heading() }, style = Type.h1)
                    Text("New choices appear as you pick, and Home follows your taste.", Modifier.padding(top = 8.dp), style = Type.body, color = Hs.muted)
                    Row(
                        Modifier.padding(top = 14.dp).fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Hs.panel).clickable { focus.clearFocus(); onSpotify(board.picked) }.padding(horizontal = 16.dp, vertical = 14.dp),
                        Arrangement.spacedBy(14.dp), Alignment.CenterVertically,
                    ) {
                        Icon(Icons.Library, null, Modifier.size(22.dp), Hs.accent)
                        Column(Modifier.weight(1f)) {
                            Text("Already use Spotify?", style = Type.strong)
                            Text("Bring your playlists and liked songs", style = Type.sub)
                        }
                        Icon(Icons.Down, null, Modifier.size(18.dp).rotate(-90f), Hs.muted)
                    }
                }
            }
            stickyHeader("search") {
                Column(Modifier.fillMaxWidth().background(Hs.bg).padding(top = 8.dp, bottom = 10.dp)) {
                    SearchBox(text, { text = it }) { focus.clearFocus() }
                    if (!searching) {
                        Heading("You may also like", Modifier.padding(start = 16.dp, top = 14.dp, bottom = 8.dp))
                        LazyRow(state = strip, contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(board.suggested, { it }) { id -> Tastes.find(id)?.let { Chip(it, id in board.picked, Modifier.animateItem()) { toggle(id) } } }
                        }
                    }
                }
            }
            if (searching) results(text, board.picked) { toggle(it) }
            else Group.entries.forEach { g ->
                item(g.name) { Section(g, board, { toggle(it, g) }) { board = board.showAll(g) } }
            }
        }
        // As on the web: the button floats over the end of the list.
        Column(
            Modifier.align(Alignment.BottomCenter).fillMaxWidth().background(Brush.verticalGradient(0f to Hs.bg.copy(alpha = 0f), .28f to Hs.bg)).padding(top = 36.dp).padding(horizontal = 16.dp).navigationBarsPadding(),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            PillButton(action, Modifier.fillMaxWidth()) { onDone(board.picked) }
            TextButton("Skip") { onDone(null) }
        }
    }
}

@Composable
fun TextButton(text: String, modifier: Modifier = Modifier, onClick: () -> Unit) =
    Box(modifier.heightIn(min = 48.dp).clip(CircleShape).clickable(onClick = onClick).padding(horizontal = 24.dp), Alignment.Center) { Text(text, style = Type.strong, color = Hs.muted) }

@Composable
private fun Heading(text: String, modifier: Modifier = Modifier) = Text(text, modifier.semantics { heading() }, style = Type.h2.copy(fontSize = 17.sp, lineHeight = 22.sp))

@Composable
private fun SearchBox(text: String, onChange: (String) -> Unit, onDone: () -> Unit) = BasicTextField(
    text, { onChange(it.take(40)) }, Modifier.fillMaxWidth().padding(horizontal = 16.dp).semantics { contentDescription = "Search artists, genres and moods" },
    textStyle = Type.body, singleLine = true, cursorBrush = SolidColor(Hs.accent),
    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done), keyboardActions = KeyboardActions { onDone() },
) { field ->
    Row(Modifier.height(48.dp).background(Hs.elev, CircleShape).padding(start = 16.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
        Icon(Icons.Search, null, Modifier.size(20.dp), Hs.muted)
        Box(Modifier.weight(1f)) {
            if (text.isEmpty()) Text("Search artists, genres, moods", style = Type.body, color = Hs.muted)
            field()
        }
        if (text.isNotEmpty()) IconBtn(Icons.Close, "Clear search", size = 18.dp) { onChange("") }
    }
}

private fun LazyListScope.results(text: String, picked: List<String>, toggle: (String) -> Unit) = item("results") {
    val found = Tastes.search(text)
    val own = Tastes.custom(text)
    Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            found.take(30).forEach { t -> key(t.id) { Chip(t, t.id in picked) { toggle(t.id) } } }
            // Anything not in the lists can still be added by name.
            if (found.none { it.id == own }) Tastes.find(own)?.let { t -> key(t.id) { Chip(t, own in picked, label = if (own in picked) t.name else "Add “${t.name}”") { toggle(own) } } }
        }
        if (found.isEmpty()) Text("Not in our lists, but you can add it and Home will look for it.", Modifier.padding(top = 14.dp), style = Type.sub)
    }
}

@Composable
private fun Section(g: Group, board: Tastes.Board, toggle: (String) -> Unit, showAll: () -> Unit) {
    val ids = board.groups.getValue(g)
    // Only choices that arrive while the page is open pop in.
    val first = remember { ids.toSet() }
    Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 22.dp)) {
        Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) {
            Heading(g.title)
            if (Tastes.ALL.any { it.group == g && it.id !in ids }) TextButton("Show all", Modifier.offset(x = 16.dp), showAll) else Spacer(Modifier.height(48.dp))
        }
        LookaheadScope {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                ids.forEach { id ->
                    key(id) { Tastes.find(id)?.let { Chip(it, id in board.picked, Modifier.animateBounds(this@LookaheadScope), arrives = id !in first) { toggle(id) } } }
                }
            }
        }
    }
}

private val HUES = mapOf(Group.LANGUAGES to 18f, Group.GENRES to 262f, Group.MOODS to 325f, Group.ACTIVITIES to 200f, Group.ERAS to 42f, Group.ARTISTS to 160f)

/** Each choice has its own colours: near its group's for most, all around the wheel for artists. */
private fun colours(t: Taste): Brush {
    val h = t.id.hashCode().ushr(3)
    val hue = if (t.group == Group.ARTISTS) h % 360f else (HUES.getValue(t.group) + h % 50 - 25 + 360) % 360
    return Brush.linearGradient(listOf(Color.hsl(hue, .72f, .62f), Color.hsl((hue + 40) % 360, .68f, .36f)))
}

private fun mark(t: Taste) = t.mark.ifEmpty { if (t.group == Group.ARTISTS) t.name.split(' ').mapNotNull { w -> w.firstOrNull { it.isLetterOrDigit() } }.take(2).joinToString("").uppercase() else "" }

@Composable
private fun Chip(t: Taste, on: Boolean, modifier: Modifier = Modifier, label: String = t.name, arrives: Boolean = false, onClick: () -> Unit) {
    val touch = remember { MutableInteractionSource() }
    val pressed by touch.collectIsPressedAsState()
    val press by animateFloatAsState(if (pressed) .94f else 1f, spring(.5f, Spring.StiffnessMedium), label = "press")
    val enter = remember { Animatable(if (arrives) 0f else 1f) }
    LaunchedEffect(Unit) { enter.animateTo(1f, spring(.65f, Spring.StiffnessMediumLow)) }
    val fill by animateColorAsState(if (on) Hs.accent else Hs.panel, tween(180), label = "fill")
    val edge by animateColorAsState(if (on) Hs.accent else Hs.line, tween(180), label = "edge")
    val ink by animateColorAsState(if (on) Hs.accentInk else Hs.text, tween(180), label = "ink")
    val art = remember(t.id) { colours(t) }
    Row(
        modifier.graphicsLayer { val s = press * (.6f + .4f * enter.value); scaleX = s; scaleY = s; alpha = enter.value.coerceIn(0f, 1f) }
            .heightIn(min = 48.dp).clip(CircleShape).background(fill).border(1.dp, edge, CircleShape)
            .toggleable(on, touch, androidx.compose.foundation.LocalIndication.current, role = Role.Checkbox) { onClick() }.padding(start = 7.dp, end = 16.dp),
        Arrangement.spacedBy(9.dp), Alignment.CenterVertically,
    ) {
        Box(Modifier.size(34.dp).clip(CircleShape).then(if (on) Modifier.background(Hs.accentInk) else Modifier.background(art)), Alignment.Center) {
            if (on) Icon(Icons.Check, null, Modifier.size(18.dp), Hs.accent)
            else if (mark(t).isEmpty()) Icon(Icons.Logo, null, Modifier.size(17.dp), Color.White)
            else Text(mark(t), style = Type.strong.copy(fontSize = 13.sp), color = Color.White, maxLines = 1)
        }
        Text(label, style = Type.strong, color = ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}
