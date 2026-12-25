@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package com.harmonystream.mobile.playback

import android.net.Uri
import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSourceException
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.TransferListener
import com.harmonystream.mobile.yt.StreamResolver
import kotlin.math.min

/** `hs://track/<videoId>`: a queue entry whose real address is looked up only when the player opens it. */
fun trackUri(videoId: String): Uri = Uri.parse("hs://track/$videoId")

/**
 * Reads `hs://track/<videoId>` by asking [StreamResolver] for the real address and fetching it in ranges.
 *
 * How YouTube's servers behave decides how this works (measured December 2026):
 * - A request without a Range header is limited to about 30 KB/s. With one it runs at full speed.
 * - In about one anonymous session in five, only the first 1 MB of a file is served, and any range that reaches past it
 *   gets a 403. So the first range stops at 1 MB, which always works and holds about a minute of music. If the next one
 *   is refused, a new address is looked up while that minute plays, and reading goes on from the same byte.
 */
class StreamDataSource(private val upstream: DataSource, private val resolver: StreamResolver, private val urgent: Boolean) : DataSource {
    class Factory(private val upstream: DataSource.Factory, private val resolver: StreamResolver, private val urgent: Boolean = true) : DataSource.Factory {
        override fun createDataSource() = StreamDataSource(upstream.createDataSource(), resolver, urgent)
    }

    private var spec: DataSpec? = null
    private var position = 0L // next byte to read
    private var end = Long.MAX_VALUE // one past the last byte wanted
    private var rangeEnd = 0L // one past the last byte of the open range
    private var isOpen = false

    override fun open(dataSpec: DataSpec): Long {
        spec = dataSpec
        position = dataSpec.position
        end = if (dataSpec.length == C.LENGTH_UNSET.toLong()) Long.MAX_VALUE else dataSpec.position + dataSpec.length
        openRange()
        return if (end == Long.MAX_VALUE) C.LENGTH_UNSET.toLong() else end - position
    }

    private fun openRange() {
        val s = spec!!
        val id = s.uri.lastPathSegment!!
        var refusals = 0
        while (true) {
            val stream = resolver.resolveBlocking(id, urgent)
            val until = min(end, if (position < FREE_BYTES) FREE_BYTES else position + CHUNK_BYTES)
            val headers = stream.headers.filterKeys { !it.equals("Accept-Encoding", true) }
            val range = s.buildUpon().setUri(stream.url).setPosition(position).setLength(until - position).setHttpRequestHeaders(headers).build()
            try {
                upstream.open(range)
                isOpen = true
                // "Content-Range: bytes 0-1048575/3433514": the real size, and where this range really stops.
                val total = upstream.responseHeaders.entries.firstOrNull { it.key.equals("Content-Range", true) }
                    ?.value?.firstOrNull()?.substringAfterLast('/')?.toLongOrNull()
                if (total != null) end = min(end, total)
                rangeEnd = min(until, end)
                return
            } catch (e: HttpDataSource.InvalidResponseCodeException) {
                upstream.close()
                if (e.responseCode == 416) throw DataSourceException(PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE)
                if (e.responseCode !in REFUSED || ++refusals > 3) throw e
                Log.w("HarmonyPlay", "$id: YouTube answered ${e.responseCode} at byte $position, looking up a new address")
                resolver.reject(id, stream)
            }
        }
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (length == 0) return 0
        while (position < end) {
            if (position >= rangeEnd) {
                closeRange()
                openRange()
            }
            val n = upstream.read(buffer, offset, min(length.toLong(), rangeEnd - position).toInt())
            if (n != C.RESULT_END_OF_INPUT) {
                position += n
                return n
            }
            if (end == Long.MAX_VALUE) return C.RESULT_END_OF_INPUT // size unknown: the server says this is the end
            throw DataSourceException(PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED) // cut short; the player retries from here
        }
        return C.RESULT_END_OF_INPUT
    }

    private fun closeRange() {
        if (isOpen) {
            isOpen = false
            upstream.close()
        }
    }

    override fun getUri(): Uri? = spec?.uri // never the real one: it expires, so it must not be remembered by the cache
    override fun getResponseHeaders(): Map<String, List<String>> = upstream.responseHeaders
    override fun addTransferListener(listener: TransferListener) = upstream.addTransferListener(listener)
    override fun close() {
        spec = null
        closeRange()
    }

    private companion object {
        val REFUSED = setOf(403, 404, 410)
        const val FREE_BYTES = 1L shl 20
        const val CHUNK_BYTES = 10L shl 20 // the same piece size yt-dlp's own downloader uses
    }
}
