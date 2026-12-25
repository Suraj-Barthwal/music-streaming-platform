package com.harmonystream.mobile.yt

import android.content.Context
import android.util.Log
import kotlinx.serialization.json.Json
import java.io.File
import java.io.IOException
import java.io.InterruptedIOException
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit

/**
 * Turns a video id into a playable address, as rarely and as early as possible.
 *
 * - Addresses are cached (memory and disk) until shortly before YouTube expires them, about six hours.
 * - Requests for the same song share one lookup. A tap on a song that is being prefetched makes that lookup urgent.
 * - [focus] stops lookups the user has skipped past.
 */
class StreamResolver(context: Context, private val yt: YtDlp) {
    private class Lookup(val token: YtToken) {
        val result = CompletableFuture<StreamInfo>()
        var task: Future<*>? = null
        var started = false
        var waiters = 0
    }

    private class Refusals(val count: Int, val at: Long)

    private val launchedAt = System.currentTimeMillis()
    private val file = File(context.cacheDir, "streams.json")
    private val json = Json { ignoreUnknownKeys = true }
    private val cache = ConcurrentHashMap<String, StreamInfo>()
    private val running = HashMap<String, Lookup>() // guarded by lock
    private val refusals = ConcurrentHashMap<String, Refusals>() // songs whose new addresses were refused
    private val lock = Any()
    private val disk = Executors.newSingleThreadScheduledExecutor { Thread(it, "stream-cache").apply { isDaemon = true } }
    @Volatile private var savePending = false

    init {
        disk.execute {
            runCatching {
                if (file.exists()) json.decodeFromString<Map<String, StreamInfo>>(file.readText()).forEach { (k, v) -> if (v.fresh()) cache.putIfAbsent(k, v) }
            }
        }
    }

    private fun StreamInfo.fresh() = expiresAt - 5 * 60_000 > System.currentTimeMillis()

    fun peek(videoId: String): StreamInfo? = cache[videoId]?.takeIf { it.fresh() }

    /** The user picked this song: look it up now and stop working on any other tapped song. */
    fun focus(videoId: String) {
        synchronized(lock) {
            running.filter { (id, l) -> id != videoId && !l.token.background }.forEach { (id, l) -> stop(id, l) }
        }
        if (peek(videoId) == null) lookup(videoId, urgent = true)
    }

    /** Look songs up in the background so that playing them later is instant. Replaces earlier prefetch wishes. */
    fun prefetch(videoIds: List<String>) {
        synchronized(lock) {
            running.filter { (id, l) -> id !in videoIds && l.token.background && !l.started }.forEach { (id, l) -> stop(id, l) }
        }
        videoIds.forEach { if (peek(it) == null) lookup(it, urgent = false) }
    }

    /** For ExoPlayer's loader and prefetch threads. An interrupt (the player moved on) cancels the lookup. */
    fun resolveBlocking(videoId: String, urgent: Boolean = true): StreamInfo {
        peek(videoId)?.let { return it }
        val l = lookup(videoId, urgent)
        synchronized(lock) { l.waiters++ }
        try {
            return l.result.get()
        } catch (e: InterruptedException) {
            synchronized(lock) { if (l.waiters == 1 && !l.token.background) stop(videoId, l) }
            throw InterruptedIOException()
        } catch (e: ExecutionException) {
            throw (e.cause as? IOException) ?: IOException(e.cause)
        } finally {
            synchronized(lock) { l.waiters-- }
        }
    }

    /**
     * YouTube refused this address. The next lookup is a normal one in a new session, which nearly always works. Only a
     * song that keeps being refused goes to yt-dlp's full method, which takes several seconds.
     */
    fun reject(videoId: String, stream: StreamInfo) {
        if (!cache.remove(videoId, stream)) return // already replaced
        val now = System.currentTimeMillis()
        if (now - stream.resolvedAt < 10 * 60_000) {
            refusals.compute(videoId) { _, r -> Refusals(if (r == null || now - r.at > 30 * 60_000) 1 else r.count + 1, now) }
            // Session numbers start again with each launch, so one saved by an earlier run says nothing about this one.
            if (stream.resolvedAt > launchedAt) yt.renewSession(stream.session)
        }
        save()
    }

    fun clear() {
        cache.clear()
        refusals.clear()
        save()
    }

    private fun lookup(videoId: String, urgent: Boolean): Lookup = synchronized(lock) {
        running[videoId]?.let { l ->
            if (urgent && l.token.background) {
                l.token.background = false
                if (!l.started) {
                    l.task?.cancel(false)
                    submit(videoId, l)
                }
            }
            return l
        }
        Lookup(YtToken(background = !urgent)).also {
            running[videoId] = it
            submit(videoId, it)
        }
    }

    private fun submit(videoId: String, l: Lookup) {
        l.task = (if (l.token.background) yt.prefetch else yt.urgent).submit {
            synchronized(lock) {
                if (l.started || l.token.cancelled) return@submit
                l.started = true
            }
            try {
                val s = extract(videoId, l.token)
                cache[videoId] = s
                save()
                finish(videoId, l)
                l.result.complete(s)
            } catch (e: Throwable) {
                finish(videoId, l)
                l.result.completeExceptionally(e)
            }
        }
    }

    private fun extract(videoId: String, token: YtToken): StreamInfo {
        val refused = refusals[videoId]?.let { it.count >= 2 && System.currentTimeMillis() - it.at < 30 * 60_000 } == true
        val first = if (refused) "full" else "fast"
        return try {
            yt.resolve(videoId, first, token)
        } catch (e: YtCancelled) {
            throw e
        } catch (e: IOException) {
            // A video that is gone, private or region-blocked fails the same way in every mode.
            if (PERMANENT.containsMatchIn(e.message.orEmpty())) throw e
            Log.w(YtDlp.TAG, "$videoId: $first failed (${e.message?.take(160)}), trying the other method")
            yt.resolve(videoId, if (refused) "fast" else "full", token)
        }
    }

    private fun finish(videoId: String, l: Lookup) = synchronized(lock) { if (running[videoId] === l) running.remove(videoId) }

    /** Call with [lock] held. */
    private fun stop(videoId: String, l: Lookup) {
        l.token.cancelled = true
        l.task?.cancel(false)
        if (running[videoId] === l) running.remove(videoId)
        l.result.completeExceptionally(YtCancelled())
    }

    private fun save() {
        if (savePending) return
        savePending = true
        disk.schedule({
            savePending = false
            runCatching {
                val keep = cache.entries.filter { it.value.fresh() }.sortedByDescending { it.value.resolvedAt }.take(300).associate { it.key to it.value }
                val tmp = File(file.path + ".tmp")
                tmp.writeText(json.encodeToString(keep))
                tmp.renameTo(file)
            }
        }, 2, TimeUnit.SECONDS)
    }

    private companion object {
        val PERMANENT = Regex("video unavailable|private video|has been removed|not available in your country|members-only|confirm your age", RegexOption.IGNORE_CASE)
    }
}
