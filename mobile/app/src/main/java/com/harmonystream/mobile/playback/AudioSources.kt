@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package com.harmonystream.mobile.playback

import android.content.Context
import android.net.Uri
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.ResolvingDataSource
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.CacheWriter
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import com.harmonystream.mobile.offline.OfflineStore
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File

/**
 * Where audio bytes come from, first match wins: a downloaded file, the on-disk cache of recently played audio, then
 * YouTube. Only the last one needs an address lookup, so replays start at once even after the address has expired.
 */
class AudioSources(context: Context, private val http: OkHttpClient, stream: DataSource.Factory, offline: OfflineStore) {
    private val cache = SimpleCache(File(context.cacheDir, "audio"), LeastRecentlyUsedCacheEvictor(512L * 1024 * 1024), StandaloneDatabaseProvider(context))

    private val cached = CacheDataSource.Factory()
        .setCache(cache)
        .setCacheKeyFactory { it.uri.lastPathSegment!! }
        .setUpstreamDataSourceFactory(stream)
        .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)

    val factory: DataSource.Factory = ResolvingDataSource.Factory(DefaultDataSource.Factory(context, cached)) { spec ->
        val file = offline.file(spec.uri.lastPathSegment!!)
        if (file != null) spec.withUri(Uri.fromFile(file)) else spec
    }

    /** Opens the cache index and loads the HTTPS stack, which the first song of a session would otherwise wait for. */
    fun warmUp() {
        cache.cacheSpace
        runCatching { http.newCall(Request.Builder().url("https://redirector.googlevideo.com/generate_204").build()).execute().close() }
    }

    fun hasStart(videoId: String) = cache.isCached(videoId, 0, HEAD_BYTES)

    /** Fetches the first seconds of a song into the cache. Run it off the main thread; cancel through the writer. */
    fun headWriter(videoId: String) =
        CacheWriter(cached.createDataSource(), DataSpec.Builder().setUri(trackUri(videoId)).setLength(HEAD_BYTES).build(), null, null)

    companion object {
        const val HEAD_BYTES = 384L * 1024 // about 24 s of 128 kbit/s audio
    }
}
