package com.harmonystream.mobile.data

import com.harmonystream.mobile.core.PlaylistDetail
import com.harmonystream.mobile.core.PlaylistSummary
import com.harmonystream.mobile.core.Track
import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.exceptions.RestException
import io.github.jan.supabase.postgrest.from
import io.github.jan.supabase.postgrest.query.Columns
import io.github.jan.supabase.postgrest.query.Order
import io.github.jan.supabase.postgrest.result.PostgrestResult
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import java.time.Instant

// Column names are the ones in the Supabase tables, which mirror the web server's db.ts.
@Serializable
private data class TrackRow(@SerialName("video_id") val videoId: String, val title: String, val artist: String, val duration: Int, val thumbnail: String) {
    fun toTrack() = Track(videoId, title, artist, duration, thumbnail)
}

@Serializable
private data class WithTrack(val tracks: TrackRow? = null)

@Serializable
private data class PlaylistTrackRow(val position: Int, val tracks: TrackRow? = null)

@Serializable private data class Count(val count: Int)

@Serializable
private data class PlaylistRow(
    val id: Long, val name: String, val description: String? = null,
    @SerialName("playlist_tracks") val counts: List<Count> = emptyList(), val cover: List<PlaylistTrackRow> = emptyList(),
) {
    fun summary() = PlaylistSummary(id, name, description.orEmpty(), counts.firstOrNull()?.count ?: 0, cover.firstOrNull()?.tracks?.thumbnail?.takeIf { it.isNotEmpty() })
}

@Serializable private data class NewPlaylist(@SerialName("user_id") val userId: String, val name: String)
@Serializable private data class NewDescribedPlaylist(@SerialName("user_id") val userId: String, val name: String, val description: String)
@Serializable private data class DatedLike(@SerialName("user_id") val userId: String, @SerialName("video_id") val videoId: String, @SerialName("created_at") val createdAt: String)
@Serializable private data class NewPlaylistTrack(@SerialName("playlist_id") val playlistId: Long, @SerialName("video_id") val videoId: String, val position: Int)
@Serializable private data class UserTrack(@SerialName("user_id") val userId: String, @SerialName("video_id") val videoId: String)
@Serializable private data class Position(val position: Int)

/** The same reads and writes as the web server's library.ts and playlists.ts, against Supabase. Changes no schema. */
class LibraryRepository(private val db: SupabaseClient, private val auth: AuthRepository) {
    private val uid get() = auth.user?.id ?: throw IllegalStateException("signed out")
    private val trackCols = "tracks(video_id,title,artist,duration,thumbnail)"

    /** Supabase returns at most 1,000 rows at a time, so long lists are read in pages. */
    private suspend inline fun <reified T : Any> all(page: (LongRange) -> PostgrestResult): List<T> {
        val out = mutableListOf<T>()
        while (true) {
            val rows = page(out.size.toLong() until out.size + PAGE).decodeList<T>()
            out += rows
            if (rows.size < PAGE) return out
        }
    }

    suspend fun likes(): List<Track> = all<WithTrack> { rows ->
        db.from("likes").select(Columns.raw("created_at,$trackCols")) {
            filter { eq("user_id", uid) }
            order("created_at", Order.DESCENDING)
            order("video_id", Order.ASCENDING)
            range(rows)
        }
    }.mapNotNull { it.tracks?.toTrack() }

    /** Songs with the time each was liked. Ones that are already liked keep their own time. */
    suspend fun likeAll(songs: List<Pair<Track, String>>) {
        val user = uid
        saveTracks(songs.map { it.first })
        db.from("likes").upsert(songs.map { (t, at) -> DatedLike(user, t.videoId, at) }) {
            onConflict = "user_id,video_id"
            ignoreDuplicates = true
        }
    }

    suspend fun like(t: Track) {
        val row = UserTrack(uid, t.videoId)
        saveTrack(t)
        db.from("likes").upsert(row) {
            onConflict = "user_id,video_id"
            ignoreDuplicates = true
        }
    }

    suspend fun unlike(videoId: String) {
        db.from("likes").delete { filter { eq("user_id", uid); eq("video_id", videoId) } }
    }

    /** Raw plays, newest first; the same song can appear many times. */
    suspend fun plays(limit: Long): List<Track> = db.from("history").select(Columns.raw("id,$trackCols")) {
        filter { eq("user_id", uid) }
        order("id", Order.DESCENDING)
        limit(limit)
    }.decodeList<WithTrack>().mapNotNull { it.tracks?.toTrack() }

    suspend fun recordPlay(t: Track) {
        val row = UserTrack(uid, t.videoId) // fails here, before any request, when signed out
        saveTrack(t)
        db.from("history").insert(row)
    }

    /** Counts and first covers only: a big library would otherwise send every song each time. */
    suspend fun playlists(): List<PlaylistSummary> = all<PlaylistRow> { rows ->
        db.from("playlists").select(Columns.raw("id,name,description,playlist_tracks(count),cover:playlist_tracks(position,$trackCols)")) {
            filter { eq("user_id", uid) }
            order("updated_at", Order.DESCENDING)
            order("id", Order.DESCENDING)
            order("position", Order.ASCENDING, referencedTable = "cover")
            limit(1, referencedTable = "cover")
            range(rows)
        }
    }.map { it.summary() }

    suspend fun playlist(id: Long): PlaylistDetail? = db.from("playlists").select(Columns.raw("id,name,description")) {
        filter { eq("id", id); eq("user_id", uid) }
    }.decodeList<PlaylistRow>().firstOrNull()?.let { PlaylistDetail(it.id, it.name, it.description.orEmpty(), tracks(id)) }

    suspend fun exists(id: Long): Boolean = db.from("playlists").select(Columns.raw("id,name")) { filter { eq("id", id); eq("user_id", uid) } }.decodeList<PlaylistRow>().isNotEmpty()

    /** A playlist an earlier import made: same name, and [note] as its description. */
    suspend fun imported(name: String, note: String): Long? = db.from("playlists").select(Columns.raw("id,name")) {
        filter { eq("user_id", uid); eq("name", name); eq("description", note) }
        order("id", Order.ASCENDING)
        limit(1)
    }.decodeList<PlaylistRow>().firstOrNull()?.id

    suspend fun tracks(id: Long): List<Track> = all<PlaylistTrackRow> { rows ->
        db.from("playlist_tracks").select(Columns.raw("position,$trackCols")) {
            filter { eq("playlist_id", id) }
            order("position", Order.ASCENDING)
            order("video_id", Order.ASCENDING)
            range(rows)
        }
    }.mapNotNull { it.tracks?.toTrack() }

    suspend fun createPlaylist(name: String): PlaylistSummary = db.from("playlists").insert(NewPlaylist(uid, name)) {
        select(Columns.raw("id,name,description"))
    }.decodeSingle<PlaylistRow>().summary()

    suspend fun createPlaylist(name: String, description: String): PlaylistSummary = db.from("playlists").insert(NewDescribedPlaylist(uid, name, description)) {
        select(Columns.raw("id,name,description"))
    }.decodeSingle<PlaylistRow>().summary()

    data class Placed(val track: Track, val position: Int)

    /** Adds songs at fixed places. They must not be in the playlist yet. */
    suspend fun addAll(id: Long, songs: List<Placed>) {
        saveTracks(songs.map { it.track })
        db.from("playlist_tracks").insert(songs.map { NewPlaylistTrack(id, it.track.videoId, it.position) })
        touch(id)
    }

    suspend fun renamePlaylist(id: Long, name: String) {
        db.from("playlists").update({ set("name", name); set("updated_at", Instant.now().toString()) }) { filter { eq("id", id); eq("user_id", uid) } }
    }

    suspend fun deletePlaylist(id: Long) {
        db.from("playlists").delete { filter { eq("id", id); eq("user_id", uid) } }
    }

    /** Returns false if the song was already in the playlist. */
    suspend fun addToPlaylist(id: Long, t: Track): Boolean {
        val there = db.from("playlist_tracks").select(Columns.raw("position")) { filter { eq("playlist_id", id); eq("video_id", t.videoId) } }.decodeList<Position>()
        if (there.isNotEmpty()) return false
        saveTrack(t)
        val last = db.from("playlist_tracks").select(Columns.raw("position")) {
            filter { eq("playlist_id", id) }
            order("position", Order.DESCENDING)
            limit(1)
        }.decodeList<Position>().firstOrNull()?.position ?: -1
        db.from("playlist_tracks").insert(NewPlaylistTrack(id, t.videoId, last + 1))
        touch(id)
        return true
    }

    suspend fun removeFromPlaylist(id: Long, videoId: String) {
        db.from("playlist_tracks").delete { filter { eq("playlist_id", id); eq("video_id", videoId) } }
        touch(id)
    }

    private suspend fun touch(id: Long) {
        db.from("playlists").update({ set("updated_at", Instant.now().toString()) }) { filter { eq("id", id); eq("user_id", uid) } }
    }

    /**
     * likes, history and playlist_tracks point at tracks, so the song has to exist there first. The web server refreshes
     * the row each time; if this project's policies only let users add tracks, adding it when missing is enough.
     */
    private suspend fun saveTrack(t: Track) = saveTracks(listOf(t))

    private suspend fun saveTracks(tracks: List<Track>) {
        val rows = tracks.distinctBy { it.videoId }.map { TrackRow(it.videoId, it.title.take(300), it.artist.take(200), it.duration, it.thumbnail) }
        try {
            db.from("tracks").upsert(rows) { onConflict = "video_id" }
        } catch (e: RestException) {
            db.from("tracks").upsert(rows) {
                onConflict = "video_id"
                ignoreDuplicates = true
            }
        }
    }

    private companion object {
        const val PAGE = 1_000
    }
}
