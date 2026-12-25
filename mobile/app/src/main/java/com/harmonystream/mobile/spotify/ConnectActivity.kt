package com.harmonystream.mobile.spotify

import android.net.Uri
import android.os.Bundle
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.harmonystream.mobile.HarmonyApp
import com.harmonystream.mobile.ui.HarmonyTheme
import com.harmonystream.mobile.ui.Hs
import com.harmonystream.mobile.ui.IconBtn
import com.harmonystream.mobile.ui.Icons
import com.harmonystream.mobile.ui.Spinner
import com.harmonystream.mobile.ui.Type
import java.io.File

/** Shows [ExportPage] full screen with its address on top. Hands the export to the importer and closes. */
class ConnectActivity : ComponentActivity(), ExportPage.Listener {
    private lateinit var page: ExportPage
    private var address by mutableStateOf(ExportPage.EXPORTIFY)
    private var percent by mutableIntStateOf(0)
    private var problem by mutableStateOf<String?>(null)
    private var receiving by mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(SystemBarStyle.dark(0), SystemBarStyle.dark(0))
        super.onCreate(savedInstanceState)
        page = ExportPage(this, this)
        if (!page.open()) problem = "This phone's web viewer is too old for this. Use your browser instead."
        setContent { HarmonyTheme { Screen() } }
    }

    override fun onDestroy() {
        page.close()
        super.onDestroy()
    }

    override fun onAddress(url: String) { address = url; problem = null }
    override fun onProgress(percent: Int) { this.percent = percent }
    override fun onRefused(host: String) { problem = "$host can't be opened here. Log in with your Spotify email and password, or close this and use your browser." }
    override fun onProblem(message: String) { problem = message; receiving = false }
    override fun onReceiving() { receiving = true }
    override fun onFile(file: File, name: String, names: List<String>) {
        // Moved out of the page's folder, which is emptied each time the page opens.
        val export = File(cacheDir, "export-${System.nanoTime()}")
        if (!file.renameTo(export)) return onProblem("The export couldn't be saved. Tap Export All again.")
        (application as HarmonyApp).importer.open(export, name, names)
        finish()
    }

    @Composable
    private fun Screen() = Column(Modifier.fillMaxSize().background(Hs.bg).safeDrawingPadding()) {
        val uri = Uri.parse(address)
        val onSpotify = uri.host != "exportify.app"
        BackHandler { if (page.view.canGoBack()) page.view.goBack() else finish() }
        Row(Modifier.fillMaxWidth().background(Hs.panel).padding(end = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            IconBtn(Icons.Close, "Close", tint = Hs.text) { finish() }
            Icon(Icons.Lock, "Secure connection", Modifier.size(16.dp), Hs.accent)
            Text(
                buildAnnotatedString {
                    append(uri.host.orEmpty())
                    withStyle(SpanStyle(color = Hs.muted)) { append(uri.path.orEmpty()) }
                },
                Modifier.padding(start = 8.dp).semantics { contentDescription = "Web address: ${uri.host}${uri.path}" },
                style = Type.strong, maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
        }
        Box(Modifier.fillMaxWidth().height(2.dp)) { if (percent < 100) Box(Modifier.fillMaxWidth(percent / 100f).fillMaxHeight().background(Hs.accent)) }
        Text(
            problem ?: if (onSpotify) "This is Spotify's own page. HarmonyStream doesn't read what you type here." else "Tap Get Started and log in to Spotify. Then tap Export All and wait.",
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp).semantics { liveRegion = LiveRegionMode.Polite },
            style = Type.sub, color = if (problem != null) Hs.danger else Hs.text,
        )
        // Clipped: a web view otherwise paints its background over the whole screen, address bar included.
        Box(Modifier.weight(1f).fillMaxWidth().clipToBounds()) {
            AndroidView({ FrameLayout(it).apply { clipChildren = true; addView(page.view, MATCH_PARENT, MATCH_PARENT) } }, Modifier.fillMaxSize().clipToBounds())
            if (receiving) Column(Modifier.fillMaxSize().background(Hs.bg), Arrangement.spacedBy(16.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) {
                Spinner(32.dp)
                Text("Receiving your playlists…", style = Type.strong)
            }
        }
    }
}
