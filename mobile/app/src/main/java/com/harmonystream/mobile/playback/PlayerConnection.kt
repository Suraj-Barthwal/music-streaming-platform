package com.harmonystream.mobile.playback

import android.content.ComponentName
import android.content.Context
import android.os.SystemClock
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.MoreExecutors
import com.harmonystream.mobile.HarmonyApp
import com.harmonystream.mobile.core.Track
import kotlinx.coroutines.flow.MutableStateFlow

enum class Repeat { Off, All, One }

data class PlayerUi(
    val current: Track? = null,
    val index: Int = -1,
    val queue: List<Track> = emptyList(),
    val playing: Boolean = false,
    val loading: Boolean = false,
    val shuffle: Boolean = false,
    val repeat: Repeat = Repeat.Off,
    val error: String? = null,
)

/** A change of song, for the title banner, which takes [ms] to cross the player. */
class Transition(val to: Track, val ms: Long) {
    private val at = SystemClock.elapsedRealtime()
    /** How much of it is over, 0 to 1. */
    fun progress() = ((SystemClock.elapsedRealtime() - at).toFloat() / ms).coerceAtMost(1f)
}

/** The UI's handle on [PlaybackService]. Same actions as usePlayer in the web app's store/player.ts. Main thread only. */
class PlayerConnection(private val app: HarmonyApp) {
    val state = MutableStateFlow(PlayerUi())
    val transition = MutableStateFlow<Transition?>(null)
    private var future: ListenableFuture<MediaController>? = null
    private val controller: MediaController? get() = future?.takeIf { it.isDone }?.let { runCatching { it.get() }.getOrNull() }?.takeIf { it.isConnected }

    /** Connects if needed, then runs [block]. When already connected it runs right away. */
    private fun with(block: (MediaController) -> Unit) {
        controller?.let { return block(it) }
        val pending = future?.takeIf { !it.isDone } ?: MediaController.Builder(app as Context, SessionToken(app, ComponentName(app, PlaybackService::class.java)))
            .buildAsync().also { f ->
                future = f
                f.addListener({ runCatching { f.get() }.getOrNull()?.let { c -> c.addListener(listener(c)); publish(c) } }, MoreExecutors.directExecutor())
            }
        pending.addListener({ runCatching { pending.get() }.getOrNull()?.let(block) }, app.mainExecutor)
    }

    /** Called when the app opens, so the first tap does not also pay for starting the service. */
    fun connect() = with { publish(it) }

    private fun listener(c: MediaController) = object : Player.Listener {
        override fun onEvents(player: Player, events: Player.Events) = publish(c)
    }

    private fun publish(c: MediaController) {
        state.value = PlayerUi(
            current = c.currentMediaItem?.toTrack(),
            index = c.currentMediaItemIndex,
            queue = (0 until c.mediaItemCount).map { c.getMediaItemAt(it).toTrack() },
            playing = c.isPlaying,
            loading = c.playWhenReady && c.playbackState == Player.STATE_BUFFERING,
            shuffle = c.shuffleModeEnabled,
            repeat = when (c.repeatMode) { Player.REPEAT_MODE_ALL -> Repeat.All; Player.REPEAT_MODE_ONE -> Repeat.One; else -> Repeat.Off },
            error = c.playerError?.let(::describe),
        )
    }

    private fun describe(e: PlaybackException) = when (e.errorCode) {
        PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT -> "No connection. Check your internet and try again."
        else -> "Couldn't play this track. Try another one."
    }

    fun positionMs(): Long = controller?.currentPosition ?: 0
    fun durationMs(): Long = controller?.duration?.takeIf { it != C.TIME_UNSET } ?: ((state.value.current?.duration ?: 0) * 1000L)

    /** Play a list from [start]; the list itself is the queue. */
    fun playQueue(tracks: List<Track>, start: Int = 0) = play(tracks, start, radio = false)

    /** Play one song, then keep going with related songs. */
    fun playRadio(track: Track) = play(listOf(track), 0, radio = true)

    private fun play(tracks: List<Track>, start: Int, radio: Boolean) {
        val t = tracks.getOrNull(start) ?: return
        PlayTiming.tapped(t.videoId)
        // Feedback and the address lookup start now, before the player service has even heard about the tap.
        state.value = state.value.copy(current = t, index = start, queue = tracks, playing = false, loading = true, error = null)
        if (!app.audio.hasStart(t.videoId) && app.offline.file(t.videoId) == null) app.resolver.focus(t.videoId)
        app.radio = radio
        with { c ->
            c.setMediaItems(tracks.map { it.toMediaItem() }, start, 0)
            c.prepare()
            c.play()
        }
    }

    fun togglePlay() = with { c ->
        when {
            c.playerError != null || c.playbackState == Player.STATE_IDLE -> { c.prepare(); c.play() }
            c.playbackState == Player.STATE_ENDED -> { c.seekTo(0, 0); c.play() }
            c.playWhenReady -> c.pause()
            else -> c.play()
        }
    }

    fun next() = with { c ->
        if (c.hasNextMediaItem()) c.seekToNextMediaItem() else if (c.mediaItemCount > 0) c.seekToDefaultPosition(0)
        resume(c)
    }

    /** Back to the start of the song, or to the previous song within the first three seconds. */
    fun prev() = with { c -> c.seekToPrevious(); resume(c) }

    fun jumpTo(index: Int) = with { c -> c.seekToDefaultPosition(index); resume(c) }

    private fun resume(c: MediaController) {
        if (c.playbackState == Player.STATE_IDLE) c.prepare()
        c.play()
    }

    fun seek(ms: Long) = with { it.seekTo(ms) }
    fun toggleShuffle() = with { it.shuffleModeEnabled = !it.shuffleModeEnabled }
    fun cycleRepeat() = with {
        it.repeatMode = when (it.repeatMode) { Player.REPEAT_MODE_OFF -> Player.REPEAT_MODE_ALL; Player.REPEAT_MODE_ALL -> Player.REPEAT_MODE_ONE; else -> Player.REPEAT_MODE_OFF }
    }

    fun playNext(t: Track) = enqueue(t, "Plays next") { it.currentMediaItemIndex + 1 }
    fun addToQueue(t: Track) = enqueue(t, "Added to queue") { it.mediaItemCount }

    private fun enqueue(t: Track, message: String, at: (MediaController) -> Int) {
        if (state.value.current == null) return playQueue(listOf(t))
        with { it.addMediaItem(at(it), t.toMediaItem()) }
        app.toast(message)
    }

    fun remove(index: Int) = with { it.removeMediaItem(index) }
    fun move(from: Int, to: Int) = with { it.moveMediaItem(from, to) }

    fun stop() {
        app.radio = false
        with { it.stop(); it.clearMediaItems() }
    }
}
