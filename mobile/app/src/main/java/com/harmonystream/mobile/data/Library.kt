package com.harmonystream.mobile.data

import android.util.Log
import com.harmonystream.mobile.core.PlaylistSummary
import com.harmonystream.mobile.core.Track
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** Shared library state with optimistic updates. The counterpart of useLibrary in the web app's store/library.ts. */
class Library(private val scope: CoroutineScope, val repo: LibraryRepository, private val toast: (String) -> Unit) {
    val playlists = MutableStateFlow<List<PlaylistSummary>>(emptyList())
    val likedTracks = MutableStateFlow<List<Track>>(emptyList())
    val recent = MutableStateFlow<List<Track>>(emptyList())
    /** True when the last load from Supabase failed. */
    val failed = MutableStateFlow(false)
    private var loading: Job? = null

    fun load() {
        loading?.cancel()
        loading = scope.launch {
            failed.value = !guarded("load the library") {
                coroutineScope {
                    val p = async { repo.playlists() }
                    val l = async { repo.likes() }
                    val h = async { repo.plays(100) }
                    playlists.value = p.await()
                    likedTracks.value = l.await()
                    recent.value = h.await().distinctBy { it.videoId }
                }
            }
        }
    }

    fun reset() {
        loading?.cancel()
        playlists.value = emptyList()
        likedTracks.value = emptyList()
        recent.value = emptyList()
        failed.value = false
    }

    fun toggleLike(t: Track) {
        val was = likedTracks.value.any { it.videoId == t.videoId }
        fun apply(liked: Boolean) = likedTracks.update { l -> l.filter { it.videoId != t.videoId }.let { if (liked) listOf(t) + it else it } }
        apply(!was)
        scope.launch {
            if (guarded("update likes") { if (was) repo.unlike(t.videoId) else repo.like(t) }) {
                toast(if (was) "Removed from Liked Songs" else "Added to Liked Songs")
            } else {
                apply(was)
                toast("Couldn't update Liked Songs")
            }
        }
    }

    fun recordPlay(t: Track) {
        recent.update { l -> listOf(t) + l.filter { it.videoId != t.videoId } }
        scope.launch { guarded("save history") { repo.recordPlay(t) } }
    }

    suspend fun createPlaylist(name: String): PlaylistSummary? {
        var made: PlaylistSummary? = null
        if (!guarded("create playlist") { made = repo.createPlaylist(name) }) toast("Couldn't create the playlist")
        made?.let { p -> playlists.update { listOf(p) + it } }
        return made
    }

    fun addToPlaylist(p: PlaylistSummary, t: Track) {
        scope.launch {
            var added = false
            if (guarded("add to playlist") { added = repo.addToPlaylist(p.id, t) }) {
                toast(if (added) "Added to ${p.name}" else "Already in ${p.name}")
                if (added) refreshPlaylists()
            } else toast("Couldn't add to ${p.name}")
        }
    }

    suspend fun rename(id: Long, name: String) = change("rename the playlist") { repo.renamePlaylist(id, name) }
    suspend fun delete(id: Long) = change("delete the playlist") { repo.deletePlaylist(id) }
    suspend fun removeFrom(id: Long, videoId: String) = change("remove the song") { repo.removeFromPlaylist(id, videoId) }

    private suspend fun change(what: String, block: suspend () -> Unit): Boolean {
        val ok = guarded(what, block)
        if (ok) refreshPlaylists() else toast("Couldn't $what")
        return ok
    }

    suspend fun refreshPlaylists() = guarded("refresh playlists") { playlists.value = repo.playlists() }

    private suspend fun guarded(what: String, block: suspend () -> Unit): Boolean = try {
        block()
        true
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        Log.w("HarmonyData", "couldn't $what: ${e.message?.lineSequence()?.firstOrNull()}")
        false
    }
}
