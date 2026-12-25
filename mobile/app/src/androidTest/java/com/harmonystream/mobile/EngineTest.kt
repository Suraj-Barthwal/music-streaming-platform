package com.harmonystream.mobile

import android.content.Intent
import android.os.SystemClock
import android.util.Log
import androidx.media3.datasource.cache.SimpleCache
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.harmonystream.mobile.core.Tastes
import com.harmonystream.mobile.core.Track
import com.harmonystream.mobile.playback.AudioSources
import com.harmonystream.mobile.playback.PlayTiming
import com.harmonystream.mobile.yt.StreamInfo
import com.harmonystream.mobile.yt.StreamResolver
import com.harmonystream.mobile.yt.YtDlpUpdater
import com.harmonystream.mobile.yt.YtToken
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.last
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.FixMethodOrder
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.MethodSorters

/**
 * Runs the real engine on a device against real YouTube: no login needed, internet needed.
 * `gradlew connectedDebugAndroidTest`, then `adb logcat -s HarmonyTest HarmonyPlay HarmonyYt` for the timings.
 */
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
@RunWith(AndroidJUnit4::class)
@FixMethodOrder(MethodSorters.NAME_ASCENDING)
class EngineTest {
    private val ins = InstrumentationRegistry.getInstrumentation()
    private val app = ins.targetContext.applicationContext as HarmonyApp
    private val songs = listOf("dQw4w9WgXcQ", "kJQP7kiw5Fk", "fJ9rUzIMcZQ", "9bZkp7q19f0", "RgKAFK5djSk", "JGwWNGJdvx8").map { Track(it, "Song $it", "Test", 200, "https://i.ytimg.com/vi/$it/mqdefault.jpg") }

    private fun main(block: () -> Unit) = ins.runOnMainSync(block)
    private fun log(s: String) = Log.i("HarmonyTest", s)

    private fun waitFor(what: String, ms: Long = 20_000, check: () -> Boolean) {
        val end = SystemClock.elapsedRealtime() + ms
        while (SystemClock.elapsedRealtime() < end) {
            var ok = false
            main { ok = check() }
            if (ok) return
            Thread.sleep(25)
        }
        var state = ""
        main { state = app.player.state.value.copy(queue = emptyList()).toString() }
        throw AssertionError("timed out waiting for $what; player: $state")
    }

    private fun playing(id: String) = app.player.state.value.let { it.playing && it.current?.videoId == id } && app.player.positionMs() > 0

    @Suppress("UNCHECKED_CAST")
    private fun addresses() = StreamResolver::class.java.getDeclaredField("cache").apply { isAccessible = true }.get(app.resolver) as MutableMap<String, StreamInfo>

    /** Drops the address and the audio, so the next tap has to fetch both. */
    private fun forget(s: Track) {
        addresses().remove(s.videoId)
        val cache = AudioSources::class.java.getDeclaredField("cache").apply { isAccessible = true }.get(app.audio) as SimpleCache
        cache.removeResource(s.videoId)
        assertTrue(!app.audio.hasStart(s.videoId) && app.resolver.peek(s.videoId) == null)
    }

    @Before fun open() {
        ins.startActivitySync(Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        waitFor("yt-dlp", 40_000) { app.yt.version.value != null }
        Thread.sleep(1_500) // let the worker threads finish warming up, as they have by the time someone picks a song
    }

    @After fun quiet() = main { app.player.stop() }

    @Test fun a_tapToSoundWithNothingCached() {
        val times = (songs + Track("OPf0YbXqDm0", "Uptown Funk", "Test", 270) + Track("hT_nvWreIhg", "Counting Stars", "Test", 257)).map { s ->
            forget(s)
            main { app.player.playQueue(listOf(s)) }
            waitFor("sound from ${s.videoId}") { playing(s.videoId) }
            PlayTiming.lastMs.value!!
        }
        log("tap to sound, cold: $times ms")
        assertTrue("median tap to sound was too slow: $times", times.sorted()[times.size / 2] < 3_000)
    }

    @Test fun b_nextSongIsReadyBeforeItIsNeeded() {
        val q = listOf(songs[0], songs[4], songs[5])
        main { app.player.playQueue(q) }
        waitFor("the first song") { playing(q[0].videoId) }
        waitFor("prefetch") { app.audio.hasStart(q[1].videoId) && app.resolver.peek(q[2].videoId) != null }
        main { app.player.next() }
        waitFor("the second song") { playing(q[1].videoId) }
        log("skip to a prefetched song: ${PlayTiming.lastMs.value} ms")
        assertTrue(PlayTiming.lastMs.value!! < 1_000)
        main { app.player.seek(90_000) }
        val t0 = SystemClock.elapsedRealtime()
        waitFor("sound after a seek") { app.player.state.value.playing && app.player.positionMs() > 90_000 }
        log("seek into unloaded audio: ${SystemClock.elapsedRealtime() - t0} ms")
    }

    @Test fun c_rapidTapsEndOnTheLastSong() {
        addresses().clear()
        songs.take(5).forEach { s -> main { app.player.playQueue(listOf(s)) }; Thread.sleep(150) }
        waitFor("the last tapped song") { playing(songs[4].videoId) }
        log("last of five quick taps: ${PlayTiming.lastMs.value} ms")
    }

    @Test fun d_refusedAddressIsReplacedWithoutAnError() {
        val s = Track("60ItHLz5WEA", "Faded", "Test", 212)
        val now = System.currentTimeMillis()
        val good = app.resolver.resolveBlocking(s.videoId)
        addresses()[s.videoId] = good.copy(url = good.url.replace(Regex("sig=[^&]{8}"), "sig=AAAAAAAA"), resolvedAt = now - 3600_000)
        main { app.player.playQueue(listOf(s)) }
        waitFor("recovery") { playing(s.videoId) }
        assertNull(app.player.state.value.error)
        log("recovered from a refused address in ${PlayTiming.lastMs.value} ms")
    }

    @Test fun j_playsPastTheFirstMegabyte() {
        val s = songs[2]
        main { app.player.playQueue(listOf(s)) }
        waitFor("sound") { playing(s.videoId) }
        for (at in listOf(70_000L, 200_000L)) { // both beyond the part every session may read
            main { app.player.seek(at) }
            waitFor("sound at $at") { app.player.state.value.playing && app.player.positionMs() > at }
        }
        assertNull(app.player.state.value.error)
    }

    /** Audio players of this app that are sounding right now, as Android itself sees them. */
    private fun sounding(): Int {
        val out = android.os.ParcelFileDescriptor.AutoCloseInputStream(ins.uiAutomation.executeShellCommand("dumpsys audio")).bufferedReader().readText()
        val players = out.substringAfter("PlaybackActivityMonitor dump").substringBefore("ducked players")
        return players.lines().count { "u/pid:${android.os.Process.myUid()}/" in it && "state:started" in it }
    }

    private fun nearTheEnd(q: List<Track>, start: Int = 0, leftMs: Long = 12_000) {
        main { app.player.playQueue(q, start) }
        waitFor("the first song") { playing(q[start].videoId) }
        main { app.player.seek(app.player.durationMs() - leftMs) }
        waitFor("the seek") { app.player.state.value.playing && app.player.positionMs() > app.player.durationMs() - leftMs }
    }

    private fun withCrossfade(seconds: Int, block: () -> Unit) {
        val before = app.crossfade.value
        main { app.setCrossfade(seconds) }
        try { block() } finally { main { app.setCrossfade(before) } }
    }

    @Test fun k_crossfadeOverlapsTheSongs() = withCrossfade(5) {
        val q = listOf(songs[0], songs[4], songs[5])
        nearTheEnd(q, start = 1)
        var left = 0L
        waitFor("the crossfade") { app.player.state.value.let { s -> (s.current == q[2]).also { if (!it) left = app.player.durationMs() - app.player.positionMs() } } }
        log("crossfade began with $left ms left")
        assertTrue("began with $left ms left", left in 4_000..5_300)
        assertEquals(q.map { it.videoId }, app.player.state.value.queue.map { it.videoId })
        assertEquals(2, app.player.state.value.index)
        assertEquals(q[2].videoId, app.player.transition.value?.to?.videoId)
        Thread.sleep(1_500)
        assertTrue(app.player.state.value.playing)
        assertEquals("both songs should be sounding", 2, sounding())
        Thread.sleep(5_000)
        assertTrue(app.player.state.value.playing)
        assertEquals("only the new song should be left", 1, sounding())
        main { app.player.prev(); app.player.prev() } // the queue moved over in full, so going back still works
        waitFor("the song before") { app.player.state.value.playing && app.player.state.value.index < 2 }
    }

    @Test fun l_pauseAndSkipStopBothSongs() = withCrossfade(6) {
        val q = listOf(songs[4], songs[5], songs[0])
        nearTheEnd(q)
        waitFor("the crossfade") { app.player.state.value.current == q[1] }
        Thread.sleep(800)
        main { app.player.togglePlay() }
        Thread.sleep(800)
        assertEquals("pause must silence both songs", 0, sounding())
        nearTheEnd(q)
        waitFor("the second crossfade") { app.player.state.value.current == q[1] }
        Thread.sleep(800)
        main { app.player.next() }
        waitFor("the skipped-to song") { playing(q[2].videoId) }
        Thread.sleep(500)
        assertEquals("a skip must end the fade", 1, sounding())
    }

    @Test fun m_withCrossfadeOffSongsPlayToTheEnd() = withCrossfade(0) {
        val q = listOf(songs[4], songs[5])
        nearTheEnd(q, leftMs = 5_000)
        var left = Long.MAX_VALUE
        waitFor("the next song") { app.player.state.value.let { s -> (s.current == q[1]).also { if (!it) left = app.player.durationMs() - app.player.positionMs() } } }
        log("without crossfade the next song began with $left ms left")
        assertTrue(left < 700)
    }

    @Test fun e_searchAndRadioReturnSongs() = runBlocking {
        var t0 = SystemClock.elapsedRealtime()
        val found = app.catalog.search("daft punk")
        log("search: ${found.size} results in ${SystemClock.elapsedRealtime() - t0} ms")
        assertTrue(found.size >= 10)
        t0 = SystemClock.elapsedRealtime()
        val radio = app.catalog.radio("dQw4w9WgXcQ")
        log("radio: ${radio.size} songs in ${SystemClock.elapsedRealtime() - t0} ms")
        assertTrue(radio.size >= 5)
    }

    @Test fun n_interestsFindSongs() = runBlocking {
        val some = Tastes.ALL.filterIndexed { i, _ -> i % 8 == (System.currentTimeMillis() / 86_400_000 % 8).toInt() }.map { it.id }
        val shelves = some.chunked(6).flatMap { app.catalog.browse(null, it).last() }.filter { it.id.startsWith("interest:") }
        log("interests: ${shelves.map { "${it.title}=${it.tracks.size}" }}")
        val missing = some.map { "interest:$it" } - shelves.map { it.id }.toSet()
        assertTrue("too few songs for $missing", missing.size <= 1)
    }

    @Test fun o_tapsStayFastDuringAnImport() = runBlocking {
        val words = Tastes.ALL.map { it.name }
        val import = launch(Dispatchers.IO) { repeat(2) { n -> launch { var i = n; while (isActive) { runCatching { app.yt.match("${words[i % words.size]} song") }; i += 2 } } } }
        Thread.sleep(3_000)
        val times = songs.map { s ->
            forget(s)
            main { app.player.playQueue(listOf(s)) }
            waitFor("sound from ${s.videoId}") { playing(s.videoId) }
            Thread.sleep(1_000)
            PlayTiming.lastMs.value!!
        }
        import.cancel()
        log("tap to sound during an import: $times ms")
        assertTrue("median tap to sound was too slow: $times", times.sorted()[times.size / 2] < 3_000)
    }

    @Test fun f_radioKeepsTheQueueGoing() {
        main { app.player.playRadio(songs[0]) }
        waitFor("sound") { playing(songs[0].videoId) }
        waitFor("related songs") { app.player.state.value.queue.size > 5 }
    }

    @Test fun g_quickJsSolvesChallenges() {
        val t0 = SystemClock.elapsedRealtime()
        val s = app.yt.resolve("dQw4w9WgXcQ", "full", YtToken(false))
        log("full method with QuickJS: ${SystemClock.elapsedRealtime() - t0} ms")
        assertTrue(s.url.startsWith("https://"))
    }

    @Test fun h_downloadPlaysFromDisk() {
        val s = songs[5]
        main { app.offline.download(listOf(s)) }
        waitFor("the download", 40_000) { app.offline.file(s.videoId) != null }
        addresses().remove(s.videoId)
        main { app.player.playQueue(listOf(s)) }
        waitFor("offline sound") { playing(s.videoId) }
        log("offline song: ${PlayTiming.lastMs.value} ms")
        assertNull("a downloaded song must not need an address", app.resolver.peek(s.videoId))
        main { app.offline.remove(s.videoId) }
    }

    @Test fun i_updaterInstallsAndUsesANewYtDlp() = runBlocking {
        app.yt.version.value = "2020.1.1" // pretend to be out of date
        app.updater.update(app.yt)
        val state = app.updater.state.value
        log("updater: $state")
        assertTrue(state.toString(), state is YtDlpUpdater.State.Done)
        assertTrue(app.updater.activePath().isNotEmpty())
        addresses().clear()
        assertNotNull(app.resolver.resolveBlocking("dQw4w9WgXcQ"))
        assertEquals(java.io.File(app.updater.activePath()).name.split('.').map { it.toInt() }, app.yt.version.value!!.split('.').map { it.toInt() })
    }
}
