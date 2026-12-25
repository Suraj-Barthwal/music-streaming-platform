package com.harmonystream.mobile.spotify

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.Charset
import java.util.zip.ZipException
import java.util.zip.ZipFile

/** One song in an export. [ms] is 0 and [addedAt] empty when the file does not say. */
@Serializable
data class Song(val title: String, val artists: List<String>, val album: String = "", val ms: Long = 0, val addedAt: String = "", val uri: String = "") {
    /** The same song in two playlists has the same key, so it is looked up once. */
    val key get() = uri.ifEmpty { "${title.lowercase()}|${artists.joinToString(",").lowercase()}|${ms / 1000}" }
}

@Serializable
data class SourceList(val name: String, val liked: Boolean, val songs: List<Song>)

class BadExport(message: String) : IOException(message)

/** Reads Exportify's ZIP and CSV files, Spotify's own data download, and ordinary CSV files with a title and an artist. */
object ExportReader {
    private const val MAX_TEXT = 60L * 1024 * 1024
    private const val MAX_TOTAL = 200L * 1024 * 1024
    private const val MAX_FILES = 5_000
    private val json = Json { isLenient = true }

    /** [fileName] names a single playlist's CSV; [names] are the real playlist names, as far as they are known. */
    fun read(file: File, fileName: String, names: List<String> = emptyList()): List<SourceList> {
        if (file.length() == 0L) throw BadExport("This file is empty.")
        val zip = file.inputStream().use { it.read() == 'P'.code && it.read() == 'K'.code }
        val lists = try {
            if (zip) readZip(file, names) else file.inputStream().use { readOne(fileName, decode(limited(it, MAX_TEXT)), names) }
        } catch (e: ZipException) {
            throw BadExport("This ZIP file is damaged. Export or download it again.")
        }
        // Spotify splits a big library over several files; nothing else should repeat.
        val merged = lists.groupBy { it.liked to it.name }.map { (_, same) -> same[0].copy(songs = same.flatMap { it.songs }.distinctBy { it.key }) }.filter { it.songs.isNotEmpty() }
        if (merged.isEmpty()) throw BadExport("No songs were found in this file. Choose the ZIP or CSV from Exportify, Spotify's data download, or a CSV with title and artist columns.")
        return merged.sortedByDescending { it.liked }
    }

    private fun readZip(file: File, names: List<String>): List<SourceList> = ZipFile(file).use { z ->
        val entries = z.entries().asSequence().filter { !it.isDirectory && !it.name.startsWith("__MACOSX") }.toList()
        if (entries.size > MAX_FILES) throw BadExport("This ZIP file has too many files in it.")
        var total = 0L
        var bad: BadExport? = null
        val found = entries.flatMap { e ->
            val name = e.name.substringAfterLast('/')
            if (!name.endsWith(".csv", true) && !wantedJson(name)) return@flatMap emptyList()
            val bytes = z.getInputStream(e).use { limited(it, MAX_TEXT) }
            total += bytes.size
            if (total > MAX_TOTAL) throw BadExport("This ZIP file is too big.")
            // One odd file must not lose the rest.
            try { readOne(name, decode(bytes), names) } catch (x: BadExport) { bad = x; emptyList() }
        }
        if (found.isEmpty()) bad?.let { throw it }
        found
    }

    private fun wantedJson(name: String) = name.endsWith(".json", true) && (name.startsWith("Playlist", true) || name.startsWith("YourLibrary", true))

    private fun readOne(name: String, text: String, names: List<String>): List<SourceList> =
        if (text.trimStart().startsWith("{")) readJson(text) else readCsv(name, text, names)

    private fun limited(input: InputStream, max: Long): ByteArray {
        val out = ByteArrayOutputStream()
        val buf = ByteArray(64 * 1024)
        while (true) {
            val n = input.read(buf)
            if (n < 0) return out.toByteArray()
            out.write(buf, 0, n)
            if (out.size() > max) throw BadExport("This file is too big.")
        }
    }

    /** UTF-8 normally; Excel also writes UTF-16 and the old Windows alphabet. */
    private fun decode(b: ByteArray): String {
        fun at(i: Int) = b.getOrNull(i)?.toInt()?.and(0xff)
        if (at(0) == 0xff && at(1) == 0xfe) return String(b, 2, b.size - 2, Charsets.UTF_16LE)
        if (at(0) == 0xfe && at(1) == 0xff) return String(b, 2, b.size - 2, Charsets.UTF_16BE)
        val text = try {
            Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(b)).toString()
        } catch (e: CharacterCodingException) {
            String(b, Charset.forName("windows-1252"))
        }
        if (text.take(2_000).contains('\u0000')) throw BadExport("This isn't a ZIP or CSV file.")
        return text.removePrefix("\uFEFF")
    }

    // ---- CSV ----

    fun parseCsv(text: String): List<List<String>> {
        val head = text.lineSequence().firstOrNull { it.isNotBlank() }.orEmpty()
        val sep = listOf(',', ';', '\t').maxBy { c -> head.count { it == c } }
        val rows = mutableListOf<List<String>>()
        var row = mutableListOf<String>()
        val cell = StringBuilder()
        var quoted = false
        var i = 0
        fun endCell() { row += cell.toString(); cell.clear() }
        fun endRow() { endCell(); if (row.any { it.isNotBlank() }) rows += row; row = mutableListOf() }
        while (i < text.length) {
            val c = text[i]
            when {
                quoted && c == '"' && text.getOrNull(i + 1) == '"' -> { cell.append('"'); i++ }
                quoted && c == '"' -> quoted = false
                quoted -> cell.append(c)
                c == '"' && cell.isBlank() -> { cell.clear(); quoted = true }
                c == sep -> endCell()
                c == '\n' -> endRow()
                c != '\r' -> cell.append(c)
            }
            i++
        }
        if (cell.isNotEmpty() || row.isNotEmpty()) endRow()
        return rows
    }

    private val TITLE = listOf("track name", "title", "song", "song name", "song title", "track title", "track", "name")
    private val ARTIST = listOf("artist name(s)", "artist name", "artist names", "artist", "artists", "artist(s)", "singer", "performer")
    private val ALBUM = listOf("album name", "album", "album title")
    private val LENGTH = listOf("track duration (ms)", "duration (ms)", "duration_ms", "duration", "length", "time")
    private val ADDED = listOf("added at", "added date", "date added")
    private val LINK = listOf("track uri", "spotify uri", "uri", "track id", "spotify id", "spotify - id")
    private val PLAYLIST = listOf("playlist name", "playlist")

    private fun readCsv(fileName: String, text: String, names: List<String>): List<SourceList> {
        val rows = parseCsv(text)
        val head = rows.firstOrNull()?.map { it.trim().lowercase() } ?: throw BadExport("This file is empty.")
        val body = rows.drop(1)
        val firstLink = body.firstOrNull()?.firstOrNull().orEmpty()
        if (firstLink.startsWith("spotify:album:")) return emptyList() // Exportify's list of saved albums has no songs in it
        fun col(options: List<String>) = options.firstNotNullOfOrNull { o -> head.indexOf(o).takeIf { it >= 0 } } ?: -1
        // Exportify translates its column names into the phone's language, but their order is always the same.
        val exportify = head.size >= 19 && (firstLink.startsWith("spotify:") || head[0] == "track uri")
        val at = if (exportify) intArrayOf(1, 3, 5, 12, 18, 0, -1) else intArrayOf(col(TITLE), col(ARTIST), col(ALBUM), col(LENGTH), col(ADDED), col(LINK), col(PLAYLIST))
        val (title, artist, album) = at
        if (title < 0 || artist < 0 || title == artist) {
            if (head.size >= 19 && body.isEmpty()) return emptyList() // an empty playlist, in another language
            throw BadExport("This file needs a column called Title and one called Artist.")
        }
        fun List<String>.cell(i: Int) = getOrNull(i)?.trim().orEmpty()
        val songs = body.mapNotNull { r ->
            val name = r.cell(title)
            val uri = r.cell(at[5]).let { if (it.startsWith("http")) "" else it }
            if (name.isEmpty() || uri.startsWith("spotify:episode:")) null
            else r.cell(at[6]) to Song(name.take(300), artists(r.cell(artist), exportify), r.cell(album).take(200), length(r.cell(at[3]), head.getOrNull(at[3]).orEmpty(), exportify), r.cell(at[4]), uri)
        }
        val base = fileName.replace(Regex("""\.csv$""", RegexOption.IGNORE_CASE), "")
        return songs.groupBy({ it.first }, { it.second }).map { (list, s) ->
            if (list.isNotEmpty()) SourceList(list.take(100), isLiked(list), s)
            // Exportify calls Liked Songs "Liked" in every language, and always exports it first.
            else if (base.equals("liked", true) || isLiked(base)) SourceList("Liked Songs", true, s)
            else SourceList(realName(base, names).take(100), false, s)
        }
    }

    private fun isLiked(name: String) = name.trim().lowercase().replace('_', ' ') in setOf("liked songs", "liked")

    private fun artists(cell: String, exportify: Boolean): List<String> =
        (if (exportify) cell.split(Regex("""(?<!\\), """)).map { it.replace("\\,", ",") } else cell.split(Regex("""\s*[,;]\s*""")))
            .map { it.trim().take(200) }.filter { it.isNotEmpty() }

    /** "3:45", seconds or milliseconds. */
    private fun length(cell: String, head: String, ms: Boolean): Long {
        if (':' in cell) return cell.split(':').fold(0L) { sum, p -> sum * 60 + (p.trim().toDoubleOrNull()?.toLong() ?: return 0) } * 1000
        val n = cell.toDoubleOrNull()?.toLong()?.takeIf { it > 0 } ?: return 0
        return if (ms || "ms" in head || n > 10_000) n else n * 1000
    }

    /** What Exportify does to a playlist's name to make its file name. */
    fun fileNameFor(playlist: String) = playlist.replace(Regex("""[\u0000-\u001F\u007F/\\<>:;"|=,.?*\[\] ]+"""), "_").lowercase()

    private fun realName(base: String, names: List<String>): String {
        // Two playlists whose names give the same file name become "mix" and "mix (1)".
        val copy = Regex("""^(.*) \((\d+)\)$""").find(base)
        names.firstOrNull { fileNameFor(it) == base }?.let { return it }
        copy?.let { c -> names.distinct().filter { fileNameFor(it) == c.groupValues[1] }.let { it.getOrNull(c.groupValues[2].toInt()) ?: it.firstOrNull()?.plus(" (${c.groupValues[2]})") }?.let { return it } }
        return base.replace('_', ' ').trim().ifEmpty { "Playlist" }.replaceFirstChar { it.uppercase() }
    }

    /**
     * The names seen on Exportify's page: table cells, and the text of its progress bar ("Exporting Liked…", in any language).
     * Liked Songs always comes first and is always called "Liked", which shows what surrounds the name.
     */
    fun names(cells: List<String>, progress: List<String>): List<String> {
        val first = progress.firstOrNull { "Liked" in it } ?: return cells
        val before = first.substringBefore("Liked")
        val after = first.substringAfter("Liked")
        return progress.filter { it.length > before.length + after.length && it.startsWith(before) && it.endsWith(after) }.map { it.removePrefix(before).removeSuffix(after) } + cells
    }

    // ---- Spotify's own data download ----

    private fun JsonElement?.obj() = this as? JsonObject
    private fun JsonElement?.text() = (this as? JsonPrimitive)?.contentOrNull.orEmpty()

    private fun readJson(text: String): List<SourceList> {
        val root = runCatching { json.parseToJsonElement(text) }.getOrNull().obj() ?: throw BadExport("This file is damaged. Download it again.")
        fun song(o: JsonObject, title: String, artist: String, album: String, uri: String, added: String) =
            o[title].text().takeIf { it.isNotBlank() }?.let { Song(it.take(300), listOf(o[artist].text()).filter { a -> a.isNotBlank() }, o[album].text(), 0, added, o[uri].text()) }
        val lists = (root["playlists"] as? JsonArray)?.mapNotNull { p ->
            val o = p.obj() ?: return@mapNotNull null
            val songs = (o["items"] as? JsonArray).orEmpty().mapNotNull { i -> i.obj()?.get("track").obj()?.let { song(it, "trackName", "artistName", "albumName", "trackUri", i.obj()?.get("addedDate").text()) } }
            SourceList(o["name"].text().ifBlank { "Playlist" }.take(100), false, songs)
        }.orEmpty()
        val liked = (root["tracks"] as? JsonArray)?.mapNotNull { t -> t.obj()?.let { song(it, "track", "artist", "album", "uri", "") } }.orEmpty()
        return lists + if (liked.isEmpty()) emptyList() else listOf(SourceList("Liked Songs", true, liked))
    }
}
