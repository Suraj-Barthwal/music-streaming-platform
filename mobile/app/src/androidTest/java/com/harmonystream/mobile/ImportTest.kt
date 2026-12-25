package com.harmonystream.mobile

import android.content.Context
import android.content.ContextWrapper
import android.net.Uri
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.harmonystream.mobile.core.Track
import com.harmonystream.mobile.data.AuthRepository
import com.harmonystream.mobile.data.AuthState
import com.harmonystream.mobile.data.Library
import com.harmonystream.mobile.data.LibraryRepository
import com.harmonystream.mobile.spotify.Phase
import com.harmonystream.mobile.spotify.SpotifyImport
import io.github.jan.supabase.auth.Auth
import io.github.jan.supabase.auth.MemorySessionManager
import io.github.jan.supabase.createSupabaseClient
import io.github.jan.supabase.postgrest.Postgrest
import io.ktor.client.engine.okhttp.OkHttp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.io.IOException
import java.util.concurrent.atomic.AtomicInteger

/** Whole imports into a stand-in for Supabase that keeps the same tables and the same 1,000-row limit. Touches no real account. */
@RunWith(AndroidJUnit4::class)
class ImportTest {
    private val real = InstrumentationRegistry.getInstrumentation().targetContext
    private val home = File(real.cacheDir, "import-test")
    private val context = object : ContextWrapper(real) {
        override fun getSharedPreferences(name: String, mode: Int) = super.getSharedPreferences("test-$name", Context.MODE_PRIVATE)
        override fun getFilesDir() = File(home, "files").apply { mkdirs() }
        override fun getCacheDir() = File(home, "cache").apply { mkdirs() }
    }

    // ---- The stand-in ----
    private class Playlist(val id: Long, var name: String, val description: String?, val songs: LinkedHashMap<String, Int> = LinkedHashMap())
    private val tracks = HashMap<String, JSONObject>()
    private val playlists = LinkedHashMap<Long, Playlist>()
    private val likes = HashMap<String, String>()
    @Volatile private var broken = false
    private val searches = AtomicInteger()

    private fun answer(r: Request, body: String): Pair<Int, String> = synchronized(tracks) {
        val u = r.url
        fun eq(k: String) = u.queryParameter(k)?.removePrefix("eq.")
        fun page(rows: List<JSONObject>): String { val from = u.queryParameter("offset")?.toInt() ?: 0; return JSONArray(rows.drop(from).take(minOf(1_000, u.queryParameter("limit")?.toInt() ?: 1_000))).toString() }
        fun sent() = if (body.startsWith("[")) JSONArray(body).let { a -> List(a.length()) { a.getJSONObject(it) } } else listOf(JSONObject(body))
        if (u.encodedPath.endsWith("/verify")) return 200 to """{"access_token":"a.b.c","refresh_token":"r","token_type":"bearer","expires_in":3600,"user":{"id":"u1","aud":"authenticated","email":"a@b.co","user_metadata":{}}}"""
        when (u.encodedPath.substringAfterLast('/')) {
            "tracks" -> { sent().forEach { tracks[it.getString("video_id")] = it }; 201 to "" }
            "playlists" -> when (r.method) {
                "POST" -> sent().single().let { o -> Playlist(playlists.size + 1L, o.getString("name"), o.optString("description")).also { playlists[it.id] = it } }.let { 201 to """[{"id":${it.id},"name":${JSONObject.quote(it.name)},"description":"x"}]""" }
                "PATCH" -> 204 to ""
                else -> 200 to page(playlists.values.filter { p -> (eq("id") ?: "${p.id}") == "${p.id}" && (eq("name") ?: p.name) == p.name && (eq("description") ?: p.description) == p.description }.map { p ->
                    JSONObject().put("id", p.id).put("name", p.name).put("description", p.description).put("playlist_tracks", JSONArray().put(JSONObject().put("count", p.songs.size)))
                        .put("cover", JSONArray(p.songs.entries.sortedBy { it.value }.take(1).map { JSONObject().put("position", it.value).put("tracks", tracks[it.key]) }))
                })
            }
            "playlist_tracks" -> {
                when (r.method) {
                    "POST" -> { sent().forEach { o -> val p = playlists.getValue(o.getLong("playlist_id")); check(p.songs.put(o.getString("video_id"), o.getInt("position")) == null) { "duplicate" }; checkNotNull(tracks[o.getString("video_id")]) }; 201 to "" }
                    "DELETE" -> { playlists.getValue(eq("playlist_id")!!.toLong()).songs.remove(eq("video_id")); 204 to "" }
                    else -> 200 to page(playlists.getValue(eq("playlist_id")!!.toLong()).songs.entries.sortedBy { it.value }.map { JSONObject().put("position", it.value).put("tracks", tracks[it.key]) })
                }
            }
            "likes" -> when (r.method) {
                "POST" -> { sent().forEach { likes.putIfAbsent(it.getString("video_id"), it.getString("created_at")) }; 201 to "" }
                "DELETE" -> { likes.remove(eq("video_id")); 204 to "" }
                else -> 200 to page(likes.entries.sortedByDescending { it.value }.map { JSONObject().put("created_at", it.value).put("tracks", tracks[it.key]) })
            }
            else -> 200 to "[]"
        }
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val client = createSupabaseClient("https://stand-in.invalid", "key") {
        httpEngine = OkHttp.create {
            addInterceptor { chain ->
                if (broken) throw IOException("offline")
                val r = chain.request()
                val (status, json) = try { answer(r, Buffer().also { r.body?.writeTo(it) }.readUtf8()) } catch (e: IllegalStateException) { 409 to """{"message":"${e.message}"}""" }
                Response.Builder().request(r).protocol(Protocol.HTTP_1_1).code(status).message("x").body(json.toResponseBody("application/json".toMediaType())).build()
            }
        }
        install(Auth) { sessionManager = MemorySessionManager(); enableLifecycleCallbacks = false }
        install(Postgrest)
    }
    private val auth = AuthRepository(context, client, scope)
    private val library = Library(scope, LibraryRepository(client, auth)) {}

    /** "YouTube": finds "Song N", except that every 50th is missing and every 40th only exists live. */
    private suspend fun find(q: String): List<Track> {
        searches.incrementAndGet()
        if (broken) throw IOException("offline")
        val n = Regex("""Song (\w+)""").find(q)?.groupValues?.get(1) ?: return emptyList()
        val i = n.filter { it.isDigit() }.toIntOrNull() ?: 1
        return if (i % 50 == 0) emptyList() else if (i % 40 == 0) listOf(Track("live$n", "Song $n (Live)", "Artist", 200)) else listOf(Track("id$n", "Song $n", "Artist", 201))
    }

    private fun importer() = SpotifyImport(context, scope, library, ::find, {})
    private fun csv(songs: IntRange, tag: String = "", date: Boolean = false) = "Title,Artist,Duration,Date added\n" + songs.joinToString("") { "Song $it$tag,Artist,200,${if (date) "2024-01-%02dT00:00:00Z".format(28 - it % 28) else ""}\n" }
    private fun file(text: String) = File(context.cacheDir, "f${System.nanoTime()}").apply { writeText(text) }

    private fun SpotifyImport.read(text: String, name: String) = runBlocking {
        val f = file(text)
        open(f, name)
        withTimeout(20_000) { job.first { it?.phase == Phase.CHOOSING } }
        withTimeout(5_000) { while (f.exists()) Thread.sleep(10) } // the export is deleted once read
    }
    private fun SpotifyImport.waitDone(ms: Long = 60_000) = runBlocking { withTimeout(ms) { job.first { it?.phase == Phase.DONE }!! } }

    @Before fun login() = runBlocking {
        home.deleteRecursively()
        auth.confirmEmail("a@b.co", "123456")
        withTimeout(5_000) { auth.state.first { it is AuthState.SignedIn } }
        Unit
    }

    @After fun close() { scope.cancel(); home.deleteRecursively() }

    @Test fun namesOrderAndReport() {
        val imp = importer()
        runBlocking { imp.setUser("u1") }
        imp.read(csv(1..100), "Road Trip.csv")
        imp.start()
        val j = imp.waitDone()
        assertEquals(listOf("Road Trip"), playlists.values.map { it.name })
        assertEquals((1..100).filter { it % 50 != 0 }.map { if (it % 40 == 0) "live$it" else "id$it" }, playlists.getValue(1).songs.entries.sortedBy { it.value }.map { it.key })
        assertEquals(100 to 98, j.total to j.matched)
        assertEquals("missing first, then doubtful", listOf("Song 50", "Song 100", "Song 40", "Song 80"), j.toCheck().map { it.first.title })

        // Fixing puts the right song in the same place.
        val (song, _) = j.toCheck()[2]
        assertTrue(runBlocking { imp.fix(song, Track("right", "Song 40", "Artist", 200)) })
        assertEquals(39, playlists.getValue(1).songs["right"])
        assertFalse("live40" in playlists.getValue(1).songs)
        assertTrue(runBlocking { imp.fix(j.toCheck()[0].first, Track("found50", "Song 50", "Artist", 200)) })
        assertEquals(49, playlists.getValue(1).songs["found50"])
        imp.keep(j.toCheck()[3].first)
        assertEquals(listOf("Song 100"), imp.job.value!!.toCheck().map { it.first.title })

        // Again on this phone, then on a new one: nothing doubles.
        val before = playlists.getValue(1).songs.toMap()
        imp.read(csv(1..100), "Road Trip.csv"); imp.start(); imp.waitDone()
        assertEquals(1, playlists.size)
        assertEquals(before, playlists.getValue(1).songs.toMap())
        File(home, "files").deleteRecursively()
        val other = importer()
        runBlocking { other.setUser("u1") }
        other.read(csv(1..100), "Road Trip.csv"); other.start(); other.waitDone()
        assertEquals(1, playlists.size)
        assertEquals(before, playlists.getValue(1).songs.toMap())
    }

    @Test fun likedSongsKeepTheirOrder() {
        val imp = importer()
        runBlocking { imp.setUser("u1") }
        imp.read(csv(1..27, date = true), "liked.csv")
        imp.start(); imp.waitDone()
        assertEquals((1..27).map { "id$it" }, runBlocking { library.repo.likes() }.map { it.videoId })
        assertTrue(playlists.isEmpty())
    }

    @Test fun carriesOnAfterARestartAndWithoutInternet() {
        var imp = importer()
        runBlocking { imp.setUser("u1") }
        imp.read(csv(1..600, "x"), "Big.csv")
        imp.start()
        runBlocking { withTimeout(20_000) { imp.job.first { it!!.looked > 100 } } }
        broken = true
        assertNotNull(runBlocking { withTimeout(20_000) { imp.waiting.first { it != null } } })
        runBlocking { imp.setUser(null) } // the app goes away
        broken = false
        val searched = searches.get()
        imp = importer()
        runBlocking { imp.setUser("u1") } // and is opened again
        val j = imp.waitDone()
        assertEquals(600, j.looked)
        assertEquals((1..600).filter { it % 50 != 0 }.size, playlists.getValue(1).songs.size)
        assertEquals(1, playlists.size)
        assertTrue("songs already found were searched again", searches.get() - searched < 620)
    }

    @Test fun aLargeLibrary() {
        val imp = importer()
        runBlocking { imp.setUser("u1") }
        imp.read("Title,Artist,Duration,Playlist name\n" + (0 until 5_000).joinToString("") { "Song ${it}q,Artist,200,${if (it < 2_500) "Huge" else "List ${it % 10}"}\n" }, "all.csv")
        val t0 = System.currentTimeMillis()
        imp.start()
        val j = imp.waitDone(150_000)
        android.util.Log.i("HarmonyTest", "5000 songs without search time: ${System.currentTimeMillis() - t0} ms")
        assertEquals(5_000, j.looked)
        assertEquals(11, playlists.size)
        val huge = playlists.values.first { it.name == "Huge" }
        assertEquals("beyond the 1,000-row limit", huge.songs.size, runBlocking { library.repo.tracks(huge.id) }.size)
        assertEquals(huge.songs.size, runBlocking { library.repo.playlists() }.first { it.name == "Huge" }.trackCount)
        imp.read(csv(1..10), "x.csv")
    }

    @Test fun pauseCarryOnAndChoose() {
        val imp = importer()
        runBlocking { imp.setUser("u1") }
        imp.read("Title,Artist,Duration,Playlist name\n" + (1..400).joinToString("") { "Song ${it}p,Artist,200,${if (it <= 300) "Yes" else "No"}\n" }, "all.csv")
        imp.choose(1, false)
        imp.start()
        runBlocking { withTimeout(20_000) { imp.job.first { it!!.looked > 30 } } }
        imp.pause()
        runBlocking { withTimeout(5_000) { imp.job.first { it!!.phase == Phase.PAUSED } } }
        imp.start(); imp.waitDone()
        assertEquals(listOf("Yes"), playlists.values.map { it.name })
        assertEquals(294, playlists.getValue(1).songs.size)
    }

    @Test fun badFilesAreRefusedAndDeleted() {
        val imp = importer()
        val early = file("hello there") // shared before anyone is logged in
        imp.open(early, "notes.csv")
        runBlocking { imp.setUser("u1"); withTimeout(5_000) { imp.problem.first { it != null && "Title" in it } } }
        assertFalse(early.exists())
        assertEquals(null, imp.job.value)
        imp.open(Uri.fromFile(file("Title,Artist\na,b\n")))
        runBlocking { withTimeout(5_000) { imp.problem.first { it != null && "can't be opened" in it } } }
        assertEquals(null, imp.job.value)
    }
}
