@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package com.harmonystream.mobile.playback

import android.os.SystemClock
import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

/**
 * Blends the end of a song into the next one, like the two audio elements in the web app's store/player.ts. The ending
 * song keeps playing untouched on its own player while the next one fades in on a second, which then takes over the queue.
 *
 * Only songs that end on their own fade; a skip cuts straight over. If the next song is not loaded in time there is no
 * fade and the queue simply moves on. Main thread only.
 */
class Crossfader(
    private val scope: CoroutineScope,
    private val seconds: StateFlow<Int>,
    first: ExoPlayer,
    private val newPlayer: () -> ExoPlayer,
    private val onSwitch: (from: ExoPlayer, to: ExoPlayer, ms: Long) -> Unit,
) {
    var active = first
        private set
    private var spare: ExoPlayer? = null // created the first time a crossfade is needed
    private var fade: Job? = null
    private var watcher: Job? = null

    /** Call whenever something changes when the current song ends or what follows it. */
    fun watch() {
        watcher?.cancel()
        watcher = scope.launch {
            while (true) delay(step() ?: break)
        }
    }

    /** Does what is due now and returns how long to wait before looking again, or null when there is nothing to wait for. */
    private fun step(): Long? {
        val p = active
        val length = p.duration
        if (seconds.value == 0 || fade != null || !p.isPlaying || length == C.TIME_UNSET || p.repeatMode == Player.REPEAT_MODE_ONE || !p.hasNextMediaItem()) return null
        val left = length - p.currentPosition
        val window = min(seconds.value * 1000L, length / 2)
        if (left > window + LOAD_AHEAD_MS) return left - window - LOAD_AHEAD_MS
        if (left < SHORTEST_MS) return null
        val next = load(p)
        if (left > window) return min(left - window, 500)
        if (next.playbackState != Player.STATE_READY) return 50
        start(p, next, left - 200)
        return null
    }

    private fun load(p: ExoPlayer): ExoPlayer {
        val s = spare ?: newPlayer().also { spare = it }
        val item = p.getMediaItemAt(p.nextMediaItemIndex)
        if (s.currentMediaItem?.mediaId != item.mediaId) {
            s.volume = 0f
            s.playWhenReady = false
            s.setMediaItem(item, 0L)
            s.prepare()
        }
        return s
    }

    private fun start(from: ExoPlayer, to: ExoPlayer, ms: Long) {
        // Set first, so that nothing the players report during the hand-over starts another fade.
        fade = scope.launch(start = CoroutineStart.LAZY) {
            val t0 = SystemClock.elapsedRealtime()
            while (true) {
                val t = (SystemClock.elapsedRealtime() - t0).toFloat() / ms
                // Paused by the user, a call or unplugged headphones: the old song has to stop as well.
                if (t >= 1 || (to.playbackState == Player.STATE_READY && !to.isPlaying)) break
                from.volume = cos(t * PI / 2).toFloat()
                to.volume = sin(t * PI / 2).toFloat()
                delay(30)
            }
            finish()
        }

        // Build the rest of the queue around the loaded song, as it is at this moment.
        val at = from.nextMediaItemIndex
        val items = List(from.mediaItemCount) { from.getMediaItemAt(it) }
        to.addMediaItems(items.drop(at + 1))
        to.addMediaItems(0, items.take(at))
        to.repeatMode = from.repeatMode
        to.setShuffleOrder(from.shuffleOrder)
        to.shuffleModeEnabled = from.shuffleModeEnabled

        from.pauseAtEndOfMediaItems = true // it must not move on to the next song by itself
        from.setAudioAttributes(MUSIC, false) // hand audio focus over, or the new player's request would pause this one
        to.play()
        active = to
        spare = from
        Log.i("HarmonyPlay", "crossfade to ${to.currentMediaItem?.mediaId} over $ms ms")
        onSwitch(from, to, ms)
        fade?.start()
    }

    /** Cuts a running fade short, for example because the user skipped. */
    fun finish() {
        val job = fade ?: return
        fade = null
        job.cancel()
        active.volume = 1f
        spare?.run {
            stop()
            clearMediaItems()
            volume = 0f
            pauseAtEndOfMediaItems = false
            setAudioAttributes(MUSIC, true)
        }
        watch()
    }

    fun release() {
        watcher?.cancel()
        fade?.cancel()
        active.release()
        spare?.release()
    }

    private companion object {
        const val LOAD_AHEAD_MS = 10_000L
        const val SHORTEST_MS = 1_200L
    }
}
