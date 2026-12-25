package com.harmonystream.mobile.core

import kotlinx.serialization.Serializable

/** Same shape as `Track` in the web app's api.ts. */
@Serializable
data class Track(
    val videoId: String,
    val title: String,
    val artist: String,
    val duration: Int = 0,
    val thumbnail: String = "",
)

data class PlaylistSummary(val id: Long, val name: String, val description: String, val trackCount: Int, val cover: String?)

data class PlaylistDetail(val id: Long, val name: String, val description: String, val tracks: List<Track>)

@Serializable
data class Shelf(val id: String, val title: String, val tracks: List<Track>)

/** m:ss, like fmtTime in the web app. */
fun fmtTime(seconds: Long): String {
    val s = seconds.coerceAtLeast(0)
    return "${s / 60}:${(s % 60).toString().padStart(2, '0')}"
}

fun songs(n: Int) = if (n == 1) "1 song" else "$n songs"
