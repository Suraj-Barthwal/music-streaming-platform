package com.harmonystream.mobile.spotify

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Log
import com.harmonystream.mobile.core.Track
import com.harmonystream.mobile.core.songs
import com.harmonystream.mobile.data.Library
import com.harmonystream.mobile.data.LibraryRepository
import com.harmonystream.mobile.data.LibraryRepository.Placed
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.io.IOException
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

enum class Phase { CHOOSING, RUNNING, PAUSED, DONE }

/** [checked] is true once the user has said the match is right, or picked another song. */
@Serializable
data class Found(val verdict: Matcher.Verdict, val track: Track? = null, val checked: Boolean = false)

@Serializable
data class ImportList(val name: String, val liked: Boolean, val songs: List<Song>, val chosen: Boolean = true, val playlistId: Long? = null, val done: Boolean = false)

/** Everything about one import. Saved on the phone as it goes, so it carries on after a restart. */
@Serializable
data class ImportJob(val phase: Phase, val lists: List<ImportList>, val found: Map<String, Found> = emptyMap(), val startedAt: Long = 0) {
    private val chosen get() = lists.filter { it.chosen }
    fun wanted(): Map<String, Song> = chosen.flatMap { it.songs }.associateBy { it.key }
    val total get() = wanted().size
    val looked get() = wanted().keys.count { it in found }
    val matched get() = wanted().keys.count { found[it]?.track != null }
    /** Songs the user may want to fix: not found first, then the doubtful ones. */
    fun toCheck(): List<Pair<Song, Found>> = wanted().values.mapNotNull { s -> found[s.key]?.takeIf { it.verdict != Matcher.Verdict.FOUND && !it.checked }?.let { s to it } }.sortedBy { it.second.track != null }
}

/** Turns an export into playlists and likes. Searches with yt-dlp on this phone, and gives way to anything the user plays. */
class SpotifyImport(
    context: Context,
    private val scope: CoroutineScope,
    private val library: Library,
    private val find: suspend (String) -> List<Track>,
    private val toast: (String) -> Unit,
    private val keepAlive: () -> Unit = {},
) {
    private val resolver = context.contentResolver
    private val dir = File(context.filesDir, "import").apply { mkdirs() }
    private val inbox = File(context.cacheDir, "import-inbox")
    private val json = Json { ignoreUnknownKeys = true }
    private val repo: LibraryRepository get() = library.repo

    val job = MutableStateFlow<ImportJob?>(null)
    val reading = MutableStateFlow(false)
    /** Why the last file could not be used. */
    val problem = MutableStateFlow<String?>(null)
    /** Set while a running import cannot get on, for example without internet. */
    val waiting = MutableStateFlow<String?>(null)

    private var user: String? = null
    private var pending: (suspend () -> Unit)? = null
    private var work: Job? = null

    /** Called when someone logs in or out. An import that was under way when the app closed carries on. */
    suspend fun setUser(id: String?) {
        if (id == user) return
        work?.cancelAndJoin()
        user = id
        waiting.value = null
        problem.value = null
        job.value = if (id == null) null else withContext(Dispatchers.IO) {
            runCatching { json.decodeFromString<ImportJob>(file(id).readText()) }.getOrNull()
        }
        if (id == null) return
        pending?.let { pending = null; it() }
        if (job.value?.phase == Phase.RUNNING) run()
    }

    private fun file(id: String) = File(dir, "${id.filter { it.isLetterOrDigit() || it == '-' }}.json")

    private val writing = Mutex()
    private suspend fun save() = writing.withLock {
        val id = user ?: return@withLock
        val now = job.value
        withContext(Dispatchers.IO) {
            try {
                if (now == null) file(id).delete()
                else File(dir.apply { mkdirs() }, "job.tmp").let { it.writeText(json.encodeToString(now)); it.renameTo(file(id)) }
            } catch (e: IOException) { // a full phone, say: the import goes on, but could not resume after a restart
                Log.w(TAG, "could not save the import's progress", e)
            }
        }
    }

    // ---- Reading a file ----

    /** Takes over [export], which is deleted once it has been read. */
    fun open(export: File, name: String, names: List<String> = emptyList()) = take { read(export, name, names) }

    /** A file the user chose or shared. Only this app's copy is deleted; the user's own file is left alone. */
    fun open(uri: Uri) {
        reading.value = true
        problem.value = null
        scope.launch {
            try {
                // Anything else, such as file://, could point into this app's private files.
                if (uri.scheme != "content") throw BadExport("This file can't be opened. Choose it with the button instead.")
                val (copy, name) = withContext(Dispatchers.IO) { copy(uri) }
                take { read(copy, name, emptyList()) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                reading.value = false
                problem.value = (e as? BadExport)?.message ?: "This file couldn't be opened. Try choosing it again."
            }
        }
    }

    private fun copy(uri: Uri): Pair<File, String> {
        val name = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null } ?: "playlist.csv"
        val to = File(inbox.apply { mkdirs() }, "file-${System.nanoTime()}")
        try {
            resolver.openInputStream(uri)!!.use { input ->
                to.outputStream().use { out ->
                    val buf = ByteArray(64 * 1024)
                    var size = 0L
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        size += n
                        if (size > MAX_FILE) throw BadExport("This file is too big. Choose the ZIP or CSV with your playlists.")
                        out.write(buf, 0, n)
                    }
                }
            }
        } catch (e: Exception) {
            to.delete()
            throw e
        }
        return to to name
    }

    /** Nobody is logged in yet when a file is shared to a closed app; keep it until they are. */
    private fun take(block: suspend () -> Unit) {
        if (user == null) pending = block else scope.launch { block() }
    }

    private suspend fun read(export: File, name: String, names: List<String>) {
        reading.value = true
        problem.value = null
        try {
            if (job.value?.phase == Phase.RUNNING) throw BadExport("An import is already running. Wait for it to finish, or stop it first.")
            val lists = withContext(Dispatchers.IO) { ExportReader.read(export, name, names) }
            val old = job.value
            // What an earlier import found still holds, so running it again is quick and adds nothing twice.
            val known = old?.found.orEmpty().filter { it.value.track != null && (it.value.checked || it.value.verdict == Matcher.Verdict.FOUND) }
            job.value = ImportJob(Phase.CHOOSING, lists.map { l ->
                ImportList(l.name, l.liked, l.songs, playlistId = old?.lists?.firstOrNull { !l.liked && !it.liked && it.name == l.name }?.playlistId)
            }, known)
            save()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "could not read the export: ${e.javaClass.simpleName}")
            problem.value = (e as? BadExport)?.message ?: "This file couldn't be read. Export it again and retry."
        } finally {
            withContext(Dispatchers.IO) { export.delete() }
            reading.value = false
        }
    }

    // ---- Choosing and controlling ----

    fun choose(index: Int, on: Boolean) = job.update { j -> j?.copy(lists = j.lists.mapIndexed { i, l -> if (i == index) l.copy(chosen = on) else l }) }
    fun chooseAll(on: Boolean) = job.update { j -> j?.copy(lists = j.lists.map { it.copy(chosen = on) }) }

    fun start() {
        val j = job.value ?: return
        if (j.phase == Phase.RUNNING || j.lists.none { it.chosen }) return
        job.value = j.copy(phase = Phase.RUNNING, startedAt = if (j.phase == Phase.PAUSED) j.startedAt else System.currentTimeMillis(), lists = j.lists.map { it.copy(done = false) })
        run()
    }

    fun pause() {
        val running = work
        scope.launch {
            running?.cancelAndJoin()
            job.update { if (it?.phase == Phase.RUNNING) it.copy(phase = Phase.PAUSED) else it }
            waiting.value = null
            save()
        }
    }

    /** Forget a file that was not imported, or a finished import's report. Playlists stay. */
    fun close() {
        problem.value = null
        job.update { if (it?.phase == Phase.RUNNING) it else null }
        scope.launch { save() }
    }

    // ---- Importing ----

    private fun run() {
        keepAlive()
        work = scope.launch(Dispatchers.Default) {
            save()
            var tries = 0
            while (true) {
                try {
                    importAll { tries = 0 }
                    break
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    // No internet, or a service asking to slow down. Nothing is lost: carry on from here in a while.
                    Log.w(TAG, "import paused: ${e.javaClass.simpleName} ${e.message?.lineSequence()?.firstOrNull()?.take(120)}")
                    save()
                    waiting.value = "Waiting for the connection. The import carries on by itself."
                    delay(WAITS[minOf(tries++, WAITS.size - 1)])
                }
            }
            waiting.value = null
            job.update { it?.copy(phase = Phase.DONE) }
            save()
            library.load()
        }
    }

    private suspend fun importAll(progress: () -> Unit) {
        var savedAt = System.currentTimeMillis()
        job.value!!.lists.forEachIndexed { index, list ->
            if (!list.chosen || list.done) return@forEachIndexed
            val target = if (list.liked) Target(null, repo.likes()) else playlist(index, list)
            val there = target.there.mapTo(HashSet()) { it.videoId }
            val nearby = Nearby(target.there)
            list.songs.withIndex().chunked(CHUNK).forEach { chunk ->
                coroutineScope { chunk.map { (_, s) -> async { lookUp(s, nearby) } }.awaitAll() }
                val found = job.value!!.found
                val add = chunk.mapNotNull { (i, s) -> found[s.key]?.track?.let { i to it } }.filter { there.add(it.second.videoId) }
                try {
                    if (add.isNotEmpty()) target.add(add, list)
                } catch (e: Exception) {
                    add.forEach { there -= it.second.videoId }
                    throw e
                }
                progress()
                waiting.value = null
                if (System.currentTimeMillis() - savedAt > 4_000) { save(); savedAt = System.currentTimeMillis() }
            }
            edit(index) { it.copy(done = true) }
            save()
            library.refreshPlaylists()
        }
    }

    private fun edit(index: Int, change: (ImportList) -> ImportList) = job.update { j -> j?.copy(lists = j.lists.mapIndexed { i, l -> if (i == index) change(l) else l }) }

    private suspend fun lookUp(s: Song, nearby: Nearby) {
        if (s.key in job.value!!.found) return
        // Already in this playlist from an earlier import, perhaps made on another phone?
        val here = Matcher.best(s, nearby.of(s))
        val match = if (here.verdict == Matcher.Verdict.FOUND) here else {
            var tracks = emptyList<Track>()
            var best = Matcher.Match(Matcher.Verdict.MISSING, null)
            for (q in Matcher.queries(s)) {
                tracks = (tracks + search(q)).distinctBy { it.videoId }
                best = Matcher.best(s, tracks)
                if (best.verdict == Matcher.Verdict.FOUND) break
            }
            best
        }
        job.update { j -> j?.copy(found = j.found + (s.key to Found(match.verdict, match.track))) }
    }

    private suspend fun search(query: String): List<Track> {
        repeat(2) {
            try { return find(query) } catch (e: CancellationException) { throw e } catch (e: Exception) { delay(1_500) }
        }
        return find(query)
    }

    /** Where a list goes: Liked Songs when [id] is null, otherwise a playlist. [there] is what it already has. */
    private inner class Target(val id: Long?, val there: List<Track>) {
        suspend fun add(songs: List<Pair<Int, Track>>, list: ImportList) =
            if (id == null) repo.likeAll(songs.map { (i, t) -> t to likedAt(list, i) }) else repo.addAll(id, songs.map { (i, t) -> Placed(t, i) })
    }

    /** Spotify's own date, so Liked Songs keep their order. Without one, the file's order counts. */
    private fun likedAt(list: ImportList, i: Int): String {
        val text = list.songs[i].addedAt
        val at = runCatching { Instant.parse(text) }.recoverCatching { LocalDate.parse(text.take(10)).atStartOfDay().toInstant(ZoneOffset.UTC) }.getOrNull()
        return (at ?: Instant.ofEpochMilli(job.value!!.startedAt)).minusMillis(i.toLong()).toString()
    }

    private suspend fun playlist(index: Int, list: ImportList): Target {
        val id = list.playlistId?.takeIf { repo.exists(it) } ?: repo.imported(list.name, NOTE) ?: repo.createPlaylist(list.name, NOTE).id
        if (id != list.playlistId) { edit(index) { it.copy(playlistId = id) }; save() }
        return Target(id, repo.tracks(id))
    }

    /** The playlist's present songs by the words in their titles, so that each lookup compares only a few. */
    private class Nearby(tracks: List<Track>) {
        private val byWord = HashMap<String, MutableList<Track>>().apply { tracks.forEach { t -> words(t.title).forEach { getOrPut(it) { mutableListOf() } += t } } }
        private fun words(s: String) = s.lowercase().split(Regex("""[^\p{L}\p{M}\p{N}]+""")).filterTo(HashSet()) { it.isNotEmpty() }
        fun of(s: Song): List<Track> = words(Matcher.cleanTitle(s.title)).mapNotNull { byWord[it] }.minByOrNull { it.size }.orEmpty()
    }

    // ---- Fixing ----

    fun keep(song: Song) {
        job.update { j -> j?.copy(found = j.found + (song.key to j.found.getValue(song.key).copy(checked = true))) }
        scope.launch { save() }
    }

    /** Use [track] for [song], in every playlist of the import that has it. */
    suspend fun fix(song: Song, track: Track): Boolean = try {
        val j = job.value!!
        val old = j.found[song.key]?.track
        val after = j.found + (song.key to Found(Matcher.Verdict.FOUND, track, checked = true))
        j.lists.filter { it.chosen }.forEach { l ->
            val i = l.songs.indexOfFirst { it.key == song.key }
            if (i < 0) return@forEach
            val stillUsed = old == null || l.songs.any { after[it.key]?.track?.videoId == old.videoId }
            if (l.liked) {
                repo.likeAll(listOf(track to likedAt(l, i)))
                if (!stillUsed) repo.unlike(old!!.videoId)
            } else l.playlistId?.let { id ->
                if (repo.tracks(id).none { it.videoId == track.videoId }) repo.addAll(id, listOf(Placed(track, i)))
                if (!stillUsed) repo.removeFromPlaylist(id, old!!.videoId)
            }
        }
        job.update { it?.copy(found = it.found + (song.key to after.getValue(song.key))) }
        save()
        library.load()
        true
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        Log.w(TAG, "could not fix a song: ${e.javaClass.simpleName}")
        toast("Couldn't change the song. Check your connection.")
        false
    }

    companion object {
        private const val TAG = "HarmonyImport"
        /** Marks a playlist as imported, so importing again adds to it instead of making a second one. */
        const val NOTE = "Imported from Spotify"
        private const val CHUNK = 16
        private const val MAX_FILE = 100L * 1024 * 1024
        private val WAITS = longArrayOf(4_000, 10_000, 30_000, 60_000, 180_000)

        fun summary(j: ImportJob) = when {
            j.total == 0 -> "Nothing to import"
            j.matched == j.total -> "All ${songs(j.total)} found"
            else -> "${j.matched} of ${songs(j.total)} found"
        }
    }
}
