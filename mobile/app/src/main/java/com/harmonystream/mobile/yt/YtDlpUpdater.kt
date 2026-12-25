package com.harmonystream.mobile.yt

import android.content.Context
import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.zip.ZipInputStream

/**
 * Keeps yt-dlp current without an app update. YouTube changes often, and yt-dlp releases follow it.
 *
 * yt-dlp is pure Python, so an update is just the official wheel from PyPI: check its SHA-256, unpack it next to the
 * old one, load it, and keep it only if it loads. The copy inside the APK always remains as the fallback.
 */
class YtDlpUpdater(context: Context, private val http: OkHttpClient) {
    sealed interface State {
        data object Idle : State
        data object Checking : State
        data class Downloading(val version: String) : State
        data class Done(val message: String) : State
        data class Failed(val message: String) : State
    }

    private val root = File(context.filesDir, "ytdlp")
    private val prefs = context.getSharedPreferences("ytdlp", Context.MODE_PRIVATE)
    private val mutex = Mutex()
    private val appVersion = context.packageManager.getPackageInfo(context.packageName, 0).lastUpdateTime
    val state = MutableStateFlow<State>(State.Idle)

    /** Folder of the installed update, or "" for the built-in version. A new APK resets to its own built-in copy. */
    fun activePath(): String {
        if (prefs.getLong("app", appVersion) != appVersion) prefs.edit().remove("active").remove("app").apply()
        val v = prefs.getString("active", null) ?: return ""
        return File(root, v).takeIf { File(it, "yt_dlp/version.py").exists() }?.path ?: ""
    }

    fun due() = System.currentTimeMillis() - prefs.getLong("checked", 0) > 24 * 3600_000L

    suspend fun update(yt: YtDlp) = mutex.withLock {
        withContext(Dispatchers.IO) {
            state.value = State.Checking
            try {
                val latest = release("yt-dlp", null)
                val have = yt.version.value
                if (have != null && !newer(latest.version, have)) {
                    prefs.edit().putLong("checked", System.currentTimeMillis()).apply()
                    state.value = State.Done("yt-dlp $have is up to date")
                    return@withContext
                }
                state.value = State.Downloading(latest.version)
                val previous = activePath()
                val dir = File(root, latest.version)
                dir.deleteRecursively()
                try {
                    unpack(download(latest), dir)
                    // The challenge-solver scripts must be the exact version this yt-dlp release was built for.
                    Regex("""yt-dlp-ejs==([\w.]+)""").find(latest.requires)?.let { unpack(download(release("yt-dlp-ejs", it.groupValues[1])), dir) }
                    yt.activate(dir.path)
                } catch (e: Throwable) {
                    dir.deleteRecursively()
                    runCatching { yt.activate(previous) }
                    throw e
                }
                prefs.edit().putString("active", latest.version).putLong("app", appVersion).putLong("checked", System.currentTimeMillis()).apply()
                root.listFiles()?.filter { it != dir }?.forEach { it.deleteRecursively() }
                state.value = State.Done("Updated to yt-dlp ${latest.version}")
            } catch (e: Throwable) {
                Log.w(YtDlp.TAG, "yt-dlp update failed", e)
                state.value = State.Failed("Couldn't update yt-dlp. The current version stays in use.")
            }
        }
    }

    private class Release(val version: String, val url: String, val sha256: String, val requires: String)

    private fun release(name: String, version: String?): Release {
        val body = get("https://pypi.org/pypi/$name/${if (version != null) "$version/" else ""}json").decodeToString()
        val j = Json.parseToJsonElement(body).jsonObject
        val wheel = j.getValue("urls").jsonArray.map { it.jsonObject }.firstOrNull { it.getValue("packagetype").jsonPrimitive.content == "bdist_wheel" }
            ?: throw IOException("no wheel for $name")
        return Release(
            j.getValue("info").jsonObject.getValue("version").jsonPrimitive.content,
            wheel.getValue("url").jsonPrimitive.content,
            wheel.getValue("digests").jsonObject.getValue("sha256").jsonPrimitive.content,
            j.getValue("info").jsonObject["requires_dist"].toString(),
        )
    }

    private fun download(r: Release): ByteArray {
        val bytes = get(r.url)
        val sha = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
        if (sha != r.sha256) throw IOException("checksum mismatch")
        return bytes
    }

    private fun get(url: String): ByteArray = http.newCall(Request.Builder().url(url).build()).execute().use {
        if (!it.isSuccessful) throw IOException("HTTP ${it.code}")
        it.body.bytes()
    }

    private fun unpack(wheel: ByteArray, dir: File) {
        val base = dir.canonicalPath + File.separator
        ZipInputStream(wheel.inputStream()).use { zip ->
            while (true) {
                val e = zip.nextEntry ?: break
                if (e.isDirectory || !(e.name.startsWith("yt_dlp/") || e.name.startsWith("yt_dlp_ejs/"))) continue
                val out = File(dir, e.name)
                if (!out.canonicalPath.startsWith(base)) throw IOException("bad path in wheel")
                out.parentFile?.mkdirs()
                out.outputStream().use { zip.copyTo(it) }
            }
        }
    }

    companion object {
        fun newer(a: String, b: String): Boolean {
            val x = a.split('.').map { it.toIntOrNull() ?: 0 }
            val y = b.split('.').map { it.toIntOrNull() ?: 0 }
            for (i in 0 until maxOf(x.size, y.size)) {
                val d = (x.getOrElse(i) { 0 }).compareTo(y.getOrElse(i) { 0 })
                if (d != 0) return d > 0
            }
            return false
        }
    }
}
