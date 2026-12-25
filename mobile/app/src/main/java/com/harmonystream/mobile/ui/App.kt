package com.harmonystream.mobile.ui

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.togetherWith
import androidx.compose.animation.core.Spring
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NamedNavArgument
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.harmonystream.mobile.HarmonyApp
import com.harmonystream.mobile.data.AuthState
import com.harmonystream.mobile.data.Setup
import com.harmonystream.mobile.spotify.Phase
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
fun App(app: HarmonyApp) = CompositionLocalProvider(LocalApp provides app) {
    val auth by app.auth.state.collectAsStateWithLifecycle()
    Box(Modifier.fillMaxSize().background(Hs.bg)) {
        when (auth) {
            AuthState.Loading -> Icon(Icons.Logo, "HarmonyStream", Modifier.size(56.dp).align(Alignment.Center), Hs.accent)
            AuthState.SignedOut -> AuthScreen()
            is AuthState.SignedIn -> if ((auth as AuthState.SignedIn).user.setup == Setup.DONE) Shell() else FirstSetup((auth as AuthState.SignedIn).user.setup)
        }
        Toasts(Modifier.align(Alignment.BottomCenter))
    }
}

/** Interests, then Spotify, then Home. The step is kept with the account, so it carries on where it stopped and never returns. */
@Composable
private fun FirstSetup(step: Setup) {
    val app = LocalApp.current
    var back by remember { mutableStateOf(false) } // looking at the first page again
    fun move(to: Setup, picks: List<String>? = null) {
        back = false
        app.scope.launch { app.auth.save(picks, to) }
    }
    val spotify = step == Setup.SPOTIFY && !back
    AnimatedContent(
        spotify, Modifier.background(Hs.bg),
        transitionSpec = { slideInHorizontally(tween(260)) { if (targetState) it else -it } togetherWith slideOutHorizontally(tween(260)) { if (targetState) -it else it } }, label = "setup",
    ) { second ->
        Box(Modifier.fillMaxSize().background(Hs.bg)) {
            if (second) {
                BackHandler { back = true }
                SpotifyPage(setup = true, WindowInsets.navigationBars.asPaddingValues(), onBack = { back = true }) { move(Setup.DONE) }
            } else InterestsPage("Continue", onDone = { move(Setup.SPOTIFY, it) }, onSpotify = { move(Setup.SPOTIFY, it) })
        }
    }
}

@Composable
private fun Shell() {
    val app = LocalApp.current
    val nav = rememberNavController()
    val player by app.player.state.collectAsStateWithLifecycle()
    var open by remember { mutableStateOf(false) }
    val hasPlayer = player.current != null
    val full = nav.currentBackStackEntryAsState().value?.destination?.route == "interests" // has its own buttons at the bottom
    val job by app.importer.job.collectAsStateWithLifecycle()
    NotificationPermission(ask = hasPlayer || job?.phase == Phase.RUNNING)
    val showImport by app.showImport.collectAsStateWithLifecycle()
    LaunchedEffect(showImport) {
        if (showImport) {
            open = false
            nav.navigate("spotify") { launchSingleTop = true }
            app.showImport.value = false
        }
    }

    Column(Modifier.fillMaxSize()) {
        Box(Modifier.weight(1f)) {
            Screens(nav, PaddingValues(bottom = if (hasPlayer) 104.dp else 16.dp))
            // The glass island from the web app: it exists only while there is a song, and springs in when one is picked.
            androidx.compose.animation.AnimatedVisibility(
                hasPlayer && !full, Modifier.align(Alignment.BottomCenter),
                enter = slideInVertically(spring(.7f, Spring.StiffnessMediumLow)) { it } + fadeIn(), exit = slideOutVertically { it } + fadeOut(),
            ) { MiniPlayer { open = true } }
        }
        if (!full) TabBar(nav)
    }
    AnimatedVisibility(open && hasPlayer, enter = slideInVertically { it }, exit = slideOutVertically { it }) {
        BackHandler { open = false }
        NowPlaying { open = false }
    }
}

private val DETAIL_PAGES = setOf("liked", "offline", "account", "interests", "spotify", "playlist/{id}")

/**
 * Tabs switch at once. A page opened from a tab slides in over it and slides out again, following the finger during a
 * back swipe. Pages are opaque and never fade, so two of them are never visible through each other.
 */
@Composable
private fun Screens(nav: NavHostController, pad: PaddingValues) {
    val slideIn = slideInHorizontally(tween(240)) { it }
    val slideOut = slideOutHorizontally(tween(200)) { it }
    fun isDetail(entry: NavBackStackEntry) = entry.destination.route in DETAIL_PAGES
    NavHost(
        nav, "home", Modifier.fillMaxSize(),
        enterTransition = { if (isDetail(targetState)) slideIn else EnterTransition.None },
        exitTransition = { if (isDetail(targetState)) ExitTransition.KeepUntilTransitionsFinished else ExitTransition.None },
        popEnterTransition = { EnterTransition.None },
        popExitTransition = { if (isDetail(initialState)) slideOut else ExitTransition.None },
        // Without these the back gesture uses the library's own effect, which shrinks the old page over the new one.
        predictivePopEnterTransition = { EnterTransition.None },
        predictivePopExitTransition = { if (isDetail(initialState)) slideOut else ExitTransition.None },
    ) {
        page("home") { HomeScreen(nav, pad) }
        page("search") { SearchScreen(pad) }
        page("library") { LibraryScreen(nav, pad) }
        page("liked") { LikedScreen(nav, pad) }
        page("offline") { OfflineScreen(nav, pad) }
        page("account") { AccountScreen(nav, pad) }
        page("interests") {
            val app = LocalApp.current
            fun save(picks: List<String>) = app.scope.launch { app.toast(if (app.auth.save(picks)) "Interests saved" else "Saved on this phone. Your account updates when you're online.") }
            fun leave() { if (nav.currentDestination?.route == "interests") nav.popBackStack() }
            LaunchedEffect(Unit) { app.auth.draft = null } // left over from closing the app here; start from what is saved
            InterestsPage("Save", onDone = { picks -> if (picks == null) app.auth.draft = null else save(picks); leave() }, onSpotify = { save(it); nav.navigate("spotify") })
        }
        page("spotify") { SpotifyPage(setup = false, pad, onBack = { nav.popBackStack() }) { nav.popBackStack() } }
        page("playlist/{id}", listOf(navArgument("id") { type = NavType.LongType })) { PlaylistScreen(nav, it.arguments!!.getLong("id"), pad) }
    }
}

private fun NavGraphBuilder.page(route: String, args: List<NamedNavArgument> = emptyList(), content: @Composable (NavBackStackEntry) -> Unit) =
    composable(route, args) { Box(Modifier.fillMaxSize().background(Hs.bg)) { content(it) } }

@Composable
private fun TabBar(nav: NavHostController) {
    val route = nav.currentBackStackEntryAsState().value?.destination?.route
    val tabs = listOf(Triple("home", "Home", Icons.Home), Triple("search", "Search", Icons.Search), Triple("library", "Library", Icons.Library))
    Row(Modifier.fillMaxWidth().background(Hs.panel).navigationBarsPadding()) {
        tabs.forEach { (id, label, icon) ->
            val on = route == id || (id == "library" && route in setOf("liked", "offline", "playlist/{id}"))
            Column(
                Modifier.weight(1f).selectable(on, role = Role.Tab) {
                    // Home is always at the bottom of the stack. Navigating to it would restore whatever was opened from it.
                    if (id == "home") nav.popBackStack("home", inclusive = false, saveState = true)
                    else nav.navigate(id) {
                        popUpTo(nav.graph.findStartDestination().id) { saveState = true }
                        launchSingleTop = true
                        restoreState = route != id && !on
                    }
                }.padding(vertical = 8.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                val tint = if (on) Hs.accent else Hs.muted
                Icon(icon, null, Modifier.size(24.dp), tint)
                Text(label, style = Type.strong.copy(fontSize = 11.sp, lineHeight = 16.sp), color = tint)
            }
        }
    }
}

@Composable
private fun Toasts(modifier: Modifier) {
    val app = LocalApp.current
    var text by remember { mutableStateOf("") }
    var shown by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        app.toasts.collect {
            text = it
            shown = true
            delay(2_200)
            shown = false
            delay(150)
        }
    }
    AnimatedVisibility(shown, modifier.navigationBarsPadding().padding(bottom = 168.dp, start = 24.dp, end = 24.dp), enter = fadeIn(), exit = fadeOut()) {
        Text(
            text, Modifier.background(Hs.text, CircleShape).padding(horizontal = 18.dp, vertical = 10.dp).semantics { liveRegion = LiveRegionMode.Polite },
            style = Type.strong, color = Hs.bg,
        )
    }
}
