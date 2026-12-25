@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package com.harmonystream.mobile.playback

import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.datasource.cache.CacheWriter
import com.harmonystream.mobile.offline.OfflineStore
import com.harmonystream.mobile.yt.StreamResolver
import java.util.concurrent.Executors

/**
 * Prepares the next songs while the current one plays: the addresses of the next two, and the first seconds of audio of
 * the very next one. Follows the player's real order, so it is also right with shuffle on.
 */
class Prefetcher(private val active: () -> Player, private val resolver: StreamResolver, private val audio: AudioSources, private val offline: OfflineStore) {
    private val io = Executors.newSingleThreadExecutor { Thread(it, "head-prefetch").apply { isDaemon = true } }
    private var planned = emptyList<String>()
    private var writer: CacheWriter? = null

    fun plan() {
        val next = upcoming(2)
        if (next == planned) return
        planned = next
        writer?.cancel()
        val todo = next.filter { offline.file(it) == null && !audio.hasStart(it) }
        resolver.prefetch(todo)
        val first = next.firstOrNull()?.takeIf { it in todo } ?: return
        val w = audio.headWriter(first)
        writer = w
        io.execute {
            try {
                w.cache()
                Log.i("HarmonyPlay", "$first: first seconds ready")
            } catch (e: Exception) {
                Log.d("HarmonyPlay", "$first: prefetch stopped (${e.message})") // it will load normally when its turn comes
            }
        }
    }

    private fun upcoming(n: Int): List<String> {
        val player = active()
        val t = player.currentTimeline
        val ids = mutableListOf<String>()
        var i = player.currentMediaItemIndex
        val repeat = if (player.repeatMode == Player.REPEAT_MODE_ONE) Player.REPEAT_MODE_OFF else player.repeatMode // a skip still moves on
        while (ids.size < n && !t.isEmpty) {
            i = t.getNextWindowIndex(i, repeat, player.shuffleModeEnabled)
            if (i == C.INDEX_UNSET || i == player.currentMediaItemIndex) break
            ids += player.getMediaItemAt(i).mediaId
        }
        return ids
    }

    fun stop() {
        writer?.cancel()
        io.shutdownNow()
    }
}
