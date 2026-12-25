package com.harmonystream.mobile.playback

import android.os.SystemClock
import android.util.Log
import kotlinx.coroutines.flow.MutableStateFlow

/** Measures tap to sound, the number this app is built around. Shown in Account and logged as "HarmonyPlay". */
object PlayTiming {
    private var id: String? = null
    private var at = 0L
    val lastMs = MutableStateFlow<Long?>(null)

    /** The first call for a song wins, so a tap counts from the tap and not from when the player heard about it. */
    @Synchronized
    fun requested(videoId: String) {
        if (id == videoId) return
        id = videoId
        at = SystemClock.elapsedRealtime()
    }

    /** A tap always restarts the clock, even for the same song. */
    @Synchronized
    fun tapped(videoId: String) {
        id = null
        requested(videoId)
    }

    @Synchronized
    fun started(videoId: String) {
        if (id != videoId || at == 0L) return
        val ms = SystemClock.elapsedRealtime() - at
        at = 0L
        lastMs.value = ms
        Log.i("HarmonyPlay", "$videoId: first sound $ms ms after the request")
    }
}
