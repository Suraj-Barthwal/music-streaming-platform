@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package com.harmonystream.mobile.playback

import android.app.PendingIntent
import android.content.Intent
import android.util.Log
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.harmonystream.mobile.HarmonyApp
import com.harmonystream.mobile.MainActivity
import com.harmonystream.mobile.R
import com.harmonystream.mobile.core.Track
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * Owns the player. As a foreground media service it keeps playing with the app closed or the screen off, and Media3
 * draws the notification and lock-screen controls from its session.
 */
class PlaybackService : MediaSessionService() {
    private val app get() = application as HarmonyApp
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private lateinit var fader: Crossfader
    private val player get() = fader.active
    private val events = Events()
    private lateinit var session: MediaSession
    private lateinit var prefetcher: Prefetcher

    override fun onCreate() {
        super.onCreate()
        fader = Crossfader(scope, app.crossfade, newPlayer(), ::newPlayer) { from, to, ms ->
            from.removeListener(events)
            session.player = to
            to.addListener(events)
            events.crossfaded(ms)
        }
        prefetcher = Prefetcher({ player }, app.resolver, app.audio, app.offline)
        player.addListener(events)
        scope.launch { app.crossfade.collect { fader.watch() } }

        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        session = MediaSession.Builder(this, player).setSessionActivity(open).setCallback(SessionCallback()).build()
        setMediaNotificationProvider(DefaultMediaNotificationProvider.Builder(this).build().apply { setSmallIcon(R.drawable.ic_notification) })
    }

    private fun newPlayer(): ExoPlayer = ExoPlayer.Builder(this)
        .setMediaSourceFactory(DefaultMediaSourceFactory(app.audio.factory))
        .setLoadControl(
            DefaultLoadControl.Builder()
                // Start after a quarter second of audio instead of ExoPlayer's default, then buffer well ahead.
                .setBufferDurationsMs(60_000, 180_000, 250, 1_000)
                .setPrioritizeTimeOverSizeThresholds(true)
                .setBackBuffer(30_000, true)
                .build(),
        )
        // Audio focus: pause for calls, duck for short sounds. Noisy: pause when headphones disconnect.
        .setAudioAttributes(MUSIC, true)
        .setHandleAudioBecomingNoisy(true)
        .setWakeMode(C.WAKE_MODE_NETWORK)
        .build()

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo) = session

    override fun onTaskRemoved(rootIntent: Intent?) {
        if (!player.playWhenReady || player.mediaItemCount == 0) stopSelf() // swiped away while paused: go away too
    }

    override fun onDestroy() {
        prefetcher.stop()
        scope.cancel()
        session.release()
        fader.release()
        super.onDestroy()
    }

    private class SessionCallback : MediaSession.Callback {
        // Addresses do not survive the trip from a controller to the service, so put ours back from the media id.
        override fun onAddMediaItems(session: MediaSession, controller: MediaSession.ControllerInfo, items: MutableList<MediaItem>): ListenableFuture<MutableList<MediaItem>> =
            Futures.immediateFuture(items.map { it.buildUpon().setUri(trackUri(it.mediaId)).build() }.toMutableList())
    }

    private inner class Events : Player.Listener {
        private var unrecorded = false
        private var autoAdvanced = false
        private var failuresInARow = 0
        private var last: Track? = null

        /** Tells the title banner about a change of song. The very first song is not a change. */
        private fun announce(ms: Long) {
            val to = player.currentMediaItem?.toTrack()
            if (last != null && to != null) app.player.transition.value = Transition(to, ms)
            last = to
        }

        /** The next song has just started on the other player, underneath the end of this one. */
        fun crossfaded(ms: Long) {
            autoAdvanced = true
            unrecorded = true
            announce(ms)
            extendRadio()
            onStarted()
        }

        override fun onMediaItemTransition(item: MediaItem?, reason: Int) {
            fader.finish()
            fader.watch()
            if (reason != Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT) announce(BANNER_MS)
            val id = item?.mediaId ?: return
            autoAdvanced = reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO
            if (reason != Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT) {
                PlayTiming.requested(id)
                unrecorded = true
            }
            if (!app.audio.hasStart(id) && app.offline.file(id) == null) app.resolver.focus(id)
            extendRadio()
            onStarted()
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            fader.watch()
            onStarted()
        }

        override fun onPositionDiscontinuity(old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) = fader.watch()

        /** Once a song is really playing: note it in the history and get the next ones ready. */
        private fun onStarted() {
            if (!player.isPlaying) return
            val item = player.currentMediaItem ?: return
            failuresInARow = 0
            PlayTiming.started(item.mediaId)
            prefetcher.plan()
            if (unrecorded) {
                unrecorded = false
                app.library.recordPlay(item.toTrack())
            }
        }

        override fun onTimelineChanged(timeline: Timeline, reason: Int) {
            fader.watch()
            if (reason == Player.TIMELINE_CHANGE_REASON_PLAYLIST_CHANGED && player.isPlaying) prefetcher.plan()
        }

        override fun onShuffleModeEnabledChanged(on: Boolean) = orderChanged()
        override fun onRepeatModeChanged(mode: Int) = orderChanged()

        private fun orderChanged() {
            prefetcher.plan()
            fader.watch()
        }

        override fun onPlayerError(error: PlaybackException) {
            Log.w("HarmonyPlay", "playback failed: ${error.errorCodeName}", error)
            // A song that failed on its own turn is skipped, so one bad song does not end the music. A tapped one is not.
            if (autoAdvanced && ++failuresInARow <= 3 && player.hasNextMediaItem()) {
                player.seekToNextMediaItem()
                autoAdvanced = true
                player.prepare()
            }
        }
    }

    private var radioJob: Job? = null

    /** Radio: when the queue is nearly used up, add YouTube's related songs for the current one. */
    private fun extendRadio() {
        if (!app.radio || radioJob?.isActive == true || player.mediaItemCount - player.currentMediaItemIndex > 3) return
        val seed = player.currentMediaItem?.mediaId ?: return
        radioJob = scope.launch {
            val related = runCatching { app.catalog.radio(seed) }.getOrElse { return@launch }
            if (!app.radio || player.mediaItemCount == 0) return@launch
            val have = (0 until player.mediaItemCount).mapTo(HashSet()) { player.getMediaItemAt(it).mediaId }
            player.addMediaItems(related.filter { it.videoId !in have }.map { it.toMediaItem() })
        }
    }
}

internal val MUSIC: AudioAttributes = AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build()
private const val BANNER_MS = 2_400L
