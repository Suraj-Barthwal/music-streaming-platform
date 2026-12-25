package com.harmonystream.mobile.spotify

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import android.util.Base64
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.File

/**
 * exportify.app in a locked-down web view. The user logs in on Spotify's own page; this class never looks at that page.
 *
 * - Only [HOSTS] can be opened.
 * - App code runs on [EXPORTIFY] alone, and only to hand over the file the user has just exported there. The channel it
 *   uses is offered by the web view to that one origin, so no other page can see it.
 * - [close] wipes cookies and everything else the pages stored, Spotify's login and Exportify's access key included.
 */
@SuppressLint("SetJavaScriptEnabled", "RequiresFeature")
class ExportPage(context: Context, private val listener: Listener) {
    interface Listener {
        /** The address now showing, always from the web view itself. */
        fun onAddress(url: String)
        fun onProgress(percent: Int)
        /** A page outside the allowed ones was refused, for example "Continue with Google". */
        fun onRefused(host: String)
        fun onProblem(message: String)
        fun onReceiving()
        /** [name] is the export's file name; [names] are the playlists' real names, which file names do not keep. */
        fun onFile(file: File, name: String, names: List<String>)
    }

    private val folder = folder(context)
    private var expecting = false
    private var receiving: File? = null
    private var names = emptyList<String>()
    private var row = ""

    val view = WebView(context).apply {
        settings.apply {
            javaScriptEnabled = true // both sites need it
            domStorageEnabled = true // Exportify keeps its login state here
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportMultipleWindows(false)
            setGeolocationEnabled(false)
        }
        webViewClient = Client()
        webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, percent: Int) = listener.onProgress(percent)
        }
        setDownloadListener { url, _, _, _, _ -> fetch(url) }
    }

    /** False on a phone whose web view is too old to receive the file safely. */
    fun open(): Boolean {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return false
        WebView.setWebContentsDebuggingEnabled(false)
        folder.deleteRecursively()
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, false)
        WebViewCompat.addWebMessageListener(view, "harmonyExport", setOf(EXPORTIFY)) { _, message, origin, mainFrame, _ ->
            if (mainFrame && isExportify(origin)) message.data?.let(::receive)
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) WebViewCompat.addDocumentStartJavaScript(view, NOTE_NAMES, setOf(EXPORTIFY))
        wipe { view.loadUrl("$EXPORTIFY/") } // also covers a last visit that was cut off by the phone
        return true
    }

    fun close() {
        view.stopLoading()
        view.clearCache(true)
        view.clearHistory()
        wipe {}
        view.destroy()
    }

    private fun wipe(then: () -> Unit) {
        WebStorage.getInstance().deleteAllData()
        CookieManager.getInstance().run { removeAllCookies { flush(); then() } }
    }

    private inner class Client : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
            request.isForMainFrame && !allow(request.url)

        // Form posts and script redirects do not all pass through the check above.
        override fun onPageStarted(view: WebView, url: String, icon: Bitmap?) {
            if (allow(Uri.parse(url))) listener.onAddress(url) else view.stopLoading()
        }

        override fun doUpdateVisitedHistory(view: WebView, url: String, reload: Boolean) {
            if (isAllowed(Uri.parse(url))) listener.onAddress(url)
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame && error.errorCode != ERROR_UNKNOWN) listener.onProblem("The page couldn't load. Check your connection and try again.")
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            listener.onProblem("The page stopped working. Close it and try again.")
            return true
        }

        private fun allow(uri: Uri): Boolean {
            if (isAllowed(uri)) return true
            if (uri.toString() != "about:blank") listener.onRefused(uri.host ?: uri.scheme.orEmpty())
            return false
        }
    }

    /** Exportify builds its file inside the page (a "blob:" address), which Android cannot download, so ask the page for it. */
    private fun fetch(url: String) {
        if (!url.startsWith("blob:$EXPORTIFY/") || !isExportify(Uri.parse(view.url.orEmpty()))) return
        expecting = true
        listener.onReceiving()
        view.evaluateJavascript(
            """(async () => { const send = o => harmonyExport.postMessage(JSON.stringify(o)); try {
                const file = await (await fetch(${JSONObject.quote(url)})).blob(), step = 393216;
                if (file.size > $MAX_BYTES) throw 0;
                const seen = window.hsNames || {}; send({ start: true, cells: seen.cells || [], progress: seen.progress || [], row: seen.row || '' });
                for (let at = 0; at < file.size; at += step) {
                    const bytes = new Uint8Array(await file.slice(at, at + step).arrayBuffer());
                    let text = ''; for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
                    send({ part: btoa(text) });
                }
                send({ end: file.size });
            } catch (e) { send({ failed: true }); } })()""",
            null,
        )
    }

    private fun receive(message: String) {
        if (!expecting) return
        val m = runCatching { JSONObject(message) }.getOrNull() ?: return
        try {
            when {
                m.has("start") -> {
                    fun list(key: String) = m.getJSONArray(key).let { a -> List(minOf(a.length(), 5_000)) { a.getString(it) } }
                    names = ExportReader.names(list("cells"), list("progress"))
                    row = m.getString("row")
                    receiving = File(folder.apply { mkdirs() }, "export").apply { writeBytes(ByteArray(0)) }
                }
                m.has("part") -> receiving?.let { f ->
                    f.appendBytes(Base64.decode(m.getString("part"), Base64.DEFAULT))
                    check(f.length() <= MAX_BYTES)
                }
                m.has("end") -> {
                    val f = checkNotNull(receiving)
                    check(f.length() == m.getLong("end") && f.length() > 0)
                    expecting = false
                    receiving = null
                    listener.onFile(f, if (row.isEmpty()) "playlist.csv" else ExportReader.fileNameFor(row) + ".csv", names)
                }
                else -> error("the page could not read its file")
            }
        } catch (e: Exception) {
            expecting = false
            receiving = null
            folder.deleteRecursively()
            listener.onProblem("The export couldn't be read. Tap Export All again.")
        }
    }

    companion object {
        const val EXPORTIFY = "https://exportify.app"
        /** Runs on Exportify only: remembers the playlist names it shows, and which playlist's own button was tapped. */
        private const val NOTE_NAMES = """(() => {
            const cells = new Set(), progress = new Set(), seen = window.hsNames = { cells: [], progress: [], row: '' };
            const look = () => {
                document.querySelectorAll('#playlists td:nth-child(2)').forEach(e => cells.add(e.textContent.trim().slice(0, 300)));
                document.querySelectorAll('.progress-bar').forEach(e => progress.add(e.textContent.slice(0, 400)));
                seen.cells = [...cells]; seen.progress = [...progress];
            };
            new MutationObserver(look).observe(document, { subtree: true, childList: true, characterData: true });
            document.addEventListener('click', e => {
                if (!e.isTrusted) return;
                const cell = e.target.closest && e.target.closest('#playlists tbody tr');
                seen.row = cell && cell.children[1] ? cell.children[1].textContent.trim() : '';
            }, true);
        })()"""
        private const val MAX_BYTES = 100L * 1024 * 1024
        // challenge.spotify.com is Spotify's "are you human" step during login.
        private val HOSTS = setOf("exportify.app", "accounts.spotify.com", "challenge.spotify.com")

        fun folder(context: Context) = File(context.cacheDir, "spotify-export")
        fun isAllowed(uri: Uri) = uri.scheme == "https" && uri.host in HOSTS && uri.port in setOf(-1, 443) && uri.userInfo == null
        private fun isExportify(uri: Uri) = isAllowed(uri) && uri.host == "exportify.app"
    }
}
