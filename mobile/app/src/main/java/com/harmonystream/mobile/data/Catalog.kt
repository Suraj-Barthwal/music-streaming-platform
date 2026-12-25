package com.harmonystream.mobile.data

import android.content.Context
import com.harmonystream.mobile.core.MusicRules
import com.harmonystream.mobile.core.Shelf
import com.harmonystream.mobile.core.Track
import com.harmonystream.mobile.yt.YtDlp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.channelFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.time.LocalDate
import java.util.concurrent.ConcurrentHashMap

/** Search, radio and the Home shelves: the web server's routes/music.ts, running on the phone. Lists only, no audio. */
class Catalog(context: Context, private val yt: YtDlp) {
    @Serializable
    private data class Saved(val at: Long, val shelf: Shelf)

    private class Entry(val at: Long, val tracks: List<Track>)

    private val json = Json { ignoreUnknownKeys = true }
    private val file = File(context.filesDir, "shelves.json")
    private val searches = ConcurrentHashMap<String, Entry>()
    private val mixes = ConcurrentHashMap<String, Entry>()

    suspend fun search(query: String): List<Track> {
        val key = query.trim().lowercase()
        searches[key]?.takeIf { it.at > System.currentTimeMillis() - 5 * 60_000 }?.let { return it.tracks }
        return yt.search(query, 20, urgent = true).also { searches[key] = Entry(System.currentTimeMillis(), it) }
    }

    suspend fun radio(videoId: String): List<Track> = MusicRules.radio(videoId, mix(videoId))

    private suspend fun mix(videoId: String): List<Track> {
        mixes[videoId]?.takeIf { it.at > System.currentTimeMillis() - 30 * 60_000 }?.let { return it.tracks }
        return yt.mix(videoId, 30).also { mixes[videoId] = Entry(System.currentTimeMillis(), it) }
    }

    /** Shelves based on recent likes and plays. */
    suspend fun feed(liked: List<Track>, recent: List<Track>): List<Shelf> = coroutineScope {
        val seeds = MusicRules.seeds(liked, recent)
        if (seeds.isEmpty()) return@coroutineScope emptyList()
        val lists = seeds.map { s -> async { quietly { mix(s.track.videoId) }.orEmpty() } }.awaitAll()
        MusicRules.feed(seeds, lists, (liked + recent).mapTo(HashSet()) { it.videoId })
    }

    /** General shelves. Emits what was saved last time at once, then again as each stale shelf (over an hour old) is renewed. */
    fun browse(topArtist: String?, interests: List<String> = emptyList()): Flow<List<Shelf>> = channelFlow {
        val specs = MusicRules.browseShelves(topArtist, interests, LocalDate.now().toEpochDay())
        val saved = ConcurrentHashMap(withContext(Dispatchers.IO) {
            runCatching { json.decodeFromString<List<Saved>>(file.readText()) }.getOrDefault(emptyList()).associateBy { it.shelf.id }
        })
        fun current() = specs.mapNotNull { saved[it.id]?.shelf }.filter { it.tracks.size >= 3 }
        if (current().isNotEmpty()) send(current())
        val hourAgo = System.currentTimeMillis() - 3600_000
        coroutineScope {
            specs.filter { (saved[it.id]?.at ?: 0) < hourAgo }.forEach { s ->
                launch {
                    val tracks = MusicRules.shelfTracks(quietly { yt.search(s.query, 30, urgent = false) }.orEmpty())
                    if (tracks.size >= 3) {
                        saved[s.id] = Saved(System.currentTimeMillis(), Shelf(s.id, s.title, tracks))
                        send(current())
                    }
                }
            }
        }
        send(current())
        // Other days' shelves are kept too, ready for when their turn comes round.
        withContext(Dispatchers.IO) { runCatching { file.writeText(json.encodeToString(saved.values.sortedByDescending { it.at }.take(40))) } }
    }

    fun forget() {
        file.delete()
    }

    private suspend fun <T> quietly(block: suspend () -> T): T? = try {
        block()
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        null
    }
}
