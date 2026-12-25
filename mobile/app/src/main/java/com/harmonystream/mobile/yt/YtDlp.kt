package com.harmonystream.mobile.yt

import android.content.Context
import android.util.Log
import com.chaquo.python.PyObject
import com.chaquo.python.Python
import com.chaquo.python.android.AndroidPlatform
import com.harmonystream.mobile.core.Track
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.IOException
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** Read by Python while a job runs: flip [cancelled] to stop it, or [background] to make it urgent. */
class YtToken(@Volatile @JvmField var background: Boolean) {
    @Volatile @JvmField var cancelled = false
}

class YtCancelled : IOException("cancelled")

/** Direct, short-lived address of a song's audio. */
@Serializable
data class StreamInfo(val url: String, val headers: Map<String, String>, val expiresAt: Long, val resolvedAt: Long, val session: Int = -1)

/**
 * yt-dlp running inside the app's own process. Python starts once, right after launch, and stays loaded, so a tap costs
 * only the network round trips to YouTube.
 */
class YtDlp(private val context: Context, private val updatedPath: () -> String) {
    @Serializable
    private data class Reply(
        val ok: Boolean,
        val error: String? = null,
        val cancelled: Boolean = false,
        val url: String = "",
        val headers: Map<String, String> = emptyMap(),
        val expire: Long = 0,
        val session: Int = -1,
        val ms: Long = 0,
        val tracks: List<Track> = emptyList(),
    )

    private val json = Json { ignoreUnknownKeys = true }
    private val module = CompletableFuture<PyObject>()
    val version = MutableStateFlow<String?>(null)

    /** Tapped songs and typed searches. Three threads, so a request stuck on a slow network cannot block the next tap. */
    val urgent = pool("yt-urgent", 3)
    /** Upcoming songs in the queue. */
    val prefetch = pool("yt-prefetch", 1)
    /** Home shelves and radio. */
    val catalog = pool("yt-catalog", 2)
    /** Songs of a Spotify import. Its own threads, so a long import never holds up Home or the queue. */
    val importing = pool("yt-import", 2)

    fun start() {
        urgent.execute {
            val t0 = System.currentTimeMillis()
            try {
                if (!Python.isStarted()) Python.start(AndroidPlatform(context))
                val m = Python.getInstance().getModule("hs_ytdlp")
                version.value = m.callAttr("activate", updatedPath()).toString()
                module.complete(m)
                Log.i(TAG, "yt-dlp ${version.value} ready in ${System.currentTimeMillis() - t0} ms")
                runCatching { m.callAttr("prime", true) }
            } catch (e: Throwable) {
                Log.e(TAG, "Python could not start", e)
                module.completeExceptionally(e)
            }
        }
        // The other threads get their own ready-made extractor objects once Python is up.
        repeat(2) { urgent.execute { warmThread() } }
        prefetch.execute { warmThread() }
    }

    private fun warmThread() {
        runCatching {
            module.get().callAttr("load")
            module.get().callAttr("prime", false)
        }
    }

    /** Switch to another unpacked yt-dlp version ("" = the one in the APK). Throws if it does not load. */
    fun activate(path: String): String = module.get().callAttr("activate", path).toString().also { version.value = it }

    /** [mode] is "fast" (no JavaScript needed) or "full" (yt-dlp's defaults, challenges solved with QuickJS). Blocks. */
    fun resolve(videoId: String, mode: String, token: YtToken): StreamInfo {
        val r = call("resolve", videoId, mode, token)
        Log.i(TAG, "$videoId extracted in ${r.ms} ms ($mode${if (token.background) ", prefetch" else ""})")
        return StreamInfo(r.url, r.headers, r.expire * 1000, System.currentTimeMillis(), r.session)
    }

    /** YouTube refuses this session's addresses: carry on as a new anonymous visitor. */
    fun renewSession(session: Int) {
        runCatching { module.get().callAttr("renew_session", session) }
    }

    suspend fun search(query: String, limit: Int, urgent: Boolean) = list(if (urgent) this.urgent else catalog, urgent) { call("search", query, limit, it) }

    suspend fun match(query: String) = list(importing, false) { call("search", query, 12, it) }

    suspend fun mix(videoId: String, limit: Int) = list(catalog, false) { call("mix", videoId, limit, it) }

    private suspend fun list(pool: ExecutorService, isUrgent: Boolean, block: (YtToken) -> Reply): List<Track> = suspendCancellableCoroutine { c ->
        val token = YtToken(background = !isUrgent)
        c.invokeOnCancellation { token.cancelled = true }
        pool.execute {
            if (token.cancelled) return@execute
            try {
                c.resume(block(token).tracks)
            } catch (e: Throwable) {
                c.resumeWithException(e)
            }
        }
    }

    private fun call(name: String, vararg args: Any): Reply {
        val m = try {
            module.get()
        } catch (e: java.util.concurrent.ExecutionException) {
            throw IOException("yt-dlp could not start: ${e.cause?.message}", e.cause)
        }
        val r = json.decodeFromString<Reply>(m.callAttr(name, *args).toString())
        if (r.cancelled) throw YtCancelled()
        if (!r.ok) throw IOException(r.error ?: "yt-dlp failed")
        return r
    }

    private fun pool(name: String, size: Int): ExecutorService {
        val n = AtomicInteger()
        return Executors.newFixedThreadPool(size) { Thread(it, "$name-${n.incrementAndGet()}").apply { isDaemon = true } }
    }

    companion object {
        const val TAG = "HarmonyYt"
    }
}
