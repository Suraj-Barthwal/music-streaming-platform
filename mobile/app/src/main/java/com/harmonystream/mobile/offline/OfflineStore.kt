@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package com.harmonystream.mobile.offline

import android.content.Context
import android.util.Log
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import com.harmonystream.mobile.core.Track
import com.harmonystream.mobile.core.songs
import com.harmonystream.mobile.playback.trackUri
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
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

/** Songs saved on this phone. The web app does the same with IndexedDB (store/offline.ts). */
class OfflineStore(context: Context, private val scope: CoroutineScope, private val stream: DataSource.Factory, private val toast: (String) -> Unit) {
    @Serializable
    data class Item(val track: Track, val size: Long, val savedAt: Long)

    private val dir = File(context.filesDir, "offline").apply { mkdirs() }
    private val index = File(dir, "index.json")
    private val json = Json { ignoreUnknownKeys = true }
    private val oneAtATime = Mutex()

    val items = MutableStateFlow(load())
    /** Download progress from 0 to 1 by video id, for songs that are downloading or waiting. */
    val progress = MutableStateFlow<Map<String, Float>>(emptyMap())

    private fun load(): List<Item> = runCatching { json.decodeFromString<List<Item>>(index.readText()) }.getOrDefault(emptyList())
        .filter { audio(it.track.videoId).exists() }

    private fun audio(id: String) = File(dir, "$id.audio")
    fun file(id: String): File? = audio(id).takeIf { it.exists() }

    fun download(tracks: List<Track>) {
        val todo = tracks.filter { t -> file(t.videoId) == null && t.videoId !in progress.value }.distinctBy { it.videoId }
        if (todo.isEmpty()) return toast("Already downloaded")
        progress.update { p -> p + todo.associate { it.videoId to 0f } }
        if (todo.size > 1) toast("Downloading ${songs(todo.size)}")
        scope.launch {
            val ok = todo.count { save(it) }
            toast(if (ok == todo.size) "Downloaded ${songs(ok)}" else "Downloaded $ok of ${songs(todo.size)}")
        }
    }

    private suspend fun save(t: Track): Boolean = oneAtATime.withLock {
        val id = t.videoId
        val part = File(dir, "$id.part")
        try {
            withContext(Dispatchers.IO) {
                fetch(id, part)
                if (!part.renameTo(audio(id))) throw IOException("could not save the file")
            }
            items.update { listOf(Item(t, audio(id).length(), System.currentTimeMillis())) + it }
            persist()
            true
        } catch (e: IOException) {
            Log.w("HarmonyOffline", "$id: download failed", e)
            part.delete()
            false
        } finally {
            progress.update { it - id }
        }
    }

    private fun fetch(id: String, to: File) {
        val source = stream.createDataSource()
        try {
            val total = source.open(DataSpec(trackUri(id)))
            var got = 0L
            to.outputStream().use { out ->
                val buf = ByteArray(64 * 1024)
                while (true) {
                    val n = source.read(buf, 0, buf.size)
                    if (n < 0) break
                    out.write(buf, 0, n)
                    got += n
                    if (total > 0) progress.update { if (id in it) it + (id to got.toFloat() / total) else it }
                }
            }
            if (total > 0 && got != total) throw IOException("incomplete download")
        } finally {
            source.close()
        }
    }

    fun remove(id: String) {
        audio(id).delete()
        items.update { l -> l.filter { it.track.videoId != id } }
        scope.launch { persist() }
        toast("Removed download")
    }

    fun clear() {
        items.value.forEach { audio(it.track.videoId).delete() }
        items.value = emptyList()
        scope.launch { persist() }
    }

    private val writing = Mutex()
    private suspend fun persist() = writing.withLock {
        withContext(Dispatchers.IO) {
            val tmp = File(dir, "index.tmp")
            tmp.writeText(json.encodeToString(items.value))
            tmp.renameTo(index)
        }
    }
}
