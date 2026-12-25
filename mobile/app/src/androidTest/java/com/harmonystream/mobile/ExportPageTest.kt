package com.harmonystream.mobile

import android.net.Uri
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.harmonystream.mobile.spotify.ExportPage
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

/** The real exportify.app in the locked-down web view, without logging in to anything. */
@RunWith(AndroidJUnit4::class)
class ExportPageTest : ExportPage.Listener {
    private val ins = InstrumentationRegistry.getInstrumentation()
    private lateinit var page: ExportPage
    @Volatile private var address = ""
    @Volatile private var percent = 0
    @Volatile private var refused: String? = null
    @Volatile private var problem: String? = null
    private val file = CompletableFuture<ByteArray>()

    override fun onAddress(url: String) { address = url }
    override fun onProgress(percent: Int) { this.percent = percent }
    override fun onRefused(host: String) { refused = host }
    override fun onProblem(message: String) { problem = message }
    override fun onReceiving() = Unit
    private var names = emptyList<String>()
    override fun onFile(file: File, name: String, names: List<String>) { this.names = names; this.file.complete(file.readBytes()) }

    private fun waitFor(what: String, check: () -> Boolean) {
        repeat(200) { if (check()) return; Thread.sleep(100) }
        throw AssertionError("timed out waiting for $what (at $address, problem $problem, refused $refused)")
    }

    private fun js(code: String): String {
        val out = CompletableFuture<String>()
        ins.runOnMainSync { page.view.evaluateJavascript(code) { out.complete(it) } }
        return out.get(10, TimeUnit.SECONDS)
    }

    @Before fun open() {
        ins.runOnMainSync { page = ExportPage(ins.targetContext, this); assertTrue(page.open()) }
        waitFor("Exportify") { address.startsWith(ExportPage.EXPORTIFY) && percent == 100 && js("!!document.querySelector('#root button, #root a')") == "true" }
    }

    @After fun close() = ins.runOnMainSync { page.close() }

    @Test fun aFileBuiltInThePageArrivesWhole() {
        // The same steps as Exportify's own save code, with 1.2 MB of made-up bytes.
        // First, what Exportify shows while it exports.
        js("""(() => { const d = document.body.appendChild(document.createElement('div')); d.id = 'playlists';
            d.innerHTML = '<table><tbody><tr><td>x</td><td>Road Trip!</td></tr></tbody></table><div class="progress-bar">Exporting Liked...</div>';
            setTimeout(() => d.querySelector('.progress-bar').textContent = 'Exporting My Songs, 2...', 50); })()""")
        Thread.sleep(400)
        js("""(() => { const b = new Uint8Array(1200000).map((_, i) => i * 7 % 251), a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([b], { type: 'application/zip' })); a.download = 'spotify_playlists.zip'; a.click(); })()""")
        assertArrayEquals(ByteArray(1_200_000) { (it * 7 % 251).toByte() }, file.get(20, TimeUnit.SECONDS))
        assertNull(problem)
        assertEquals(listOf("Liked", "My Songs, 2", "Road Trip!"), names)
    }

    @Test fun getStartedLeadsToSpotifyWhichCannotSeeTheApp() {
        assertEquals("\"object\"", js("typeof harmonyExport"))
        js("""[...document.querySelectorAll('button, a')].find(e => /get started/i.test(e.textContent)).click()""")
        waitFor("Spotify's login page") { address.startsWith("https://accounts.spotify.com/") && percent == 100 }
        // This test may look; the app itself never runs code here.
        assertEquals("\"undefined\"", js("typeof harmonyExport"))
        waitFor("the login form") { js("!!document.querySelector('input')") == "true" }
    }

    @Test fun otherSitesAreRefused() {
        js("location.href = 'https://example.com/'")
        waitFor("the refusal") { refused == "example.com" }
        Thread.sleep(1_000)
        assertTrue(address, address.startsWith(ExportPage.EXPORTIFY))
        fun ok(u: String) = ExportPage.isAllowed(Uri.parse(u))
        assertTrue(ok("https://accounts.spotify.com/login"))
        for (bad in listOf("http://exportify.app/", "https://exportify.app.evil.com/", "https://accounts.spotify.com@evil.com/", "https://evil.com/accounts.spotify.com", "javascript:alert(1)", "file:///data", "https://accounts.spotify.com:8443/"))
            assertTrue(bad, !ok(bad))
    }

    @Test fun closingForgetsTheLogin() {
        val cookies = android.webkit.CookieManager.getInstance()
        for (site in listOf(ExportPage.EXPORTIFY, "https://accounts.spotify.com")) cookies.setCookie(site, "session=secret; Max-Age=9999; Secure")
        js("localStorage.setItem('access_token', 'secret')")
        assertTrue("secret" in cookies.getCookie("https://accounts.spotify.com").orEmpty())
        ins.runOnMainSync { page.close() }
        Thread.sleep(1_500)
        for (site in listOf(ExportPage.EXPORTIFY, "https://accounts.spotify.com")) assertTrue(site, "secret" !in cookies.getCookie(site).orEmpty())
        // Exportify keeps its access key in the page's storage. Look before opening it again, which would wipe it too.
        ins.runOnMainSync { page = ExportPage(ins.targetContext, this); percent = 0; address = ""; page.view.loadUrl(ExportPage.EXPORTIFY + "/") }
        waitFor("Exportify again") { address.startsWith(ExportPage.EXPORTIFY) && percent == 100 }
        assertEquals("null", js("localStorage.getItem('access_token')"))
    }
}
