package com.harmonystream.mobile.spotify

import com.harmonystream.mobile.core.Track
import java.text.Normalizer
import kotlin.math.abs

/** Picks the YouTube result that is the same recording as a song from an export, by title, artist and length. Pure functions. */
object Matcher {
    enum class Verdict { FOUND, UNSURE, MISSING }
    data class Match(val verdict: Verdict, val track: Track?)

    // Words that make it another recording. If only one side has one, the two are not the same song.
    private val VERSIONS = listOf(
        "live", "concert", "cover", "karaoke", "instrumental", "remix", "slowed", "reverb", "sped", "nightcore", "8d", "lofi", "lo fi", "acoustic", "unplugged", "ukulele",
        "mashup", "jukebox", "reaction", "teaser", "trailer", "promo", "tutorial", "bass boosted", "reprise", "demo", "rehearsal", "1 hour", "loop", "performs", "performance", "ringtone", "drumless", "dance practice", "choreography", "awards", "taylor s version",
    )
    private val EXTRA = Regex("""\s*[(\[](?:from|feat|ft|with|remaster|.*remaster|.*version|bonus|deluxe|original).*?[)\]]""", RegexOption.IGNORE_CASE)
    private val TAIL = Regex("""\s+-\s+(?:from\b|feat|.*remaster|.*\bversion|.*soundtrack|single|bonus|original|.*\bedit\b|radio).*$""", RegexOption.IGNORE_CASE)
    private val FEAT = Regex("""\s+(?:feat|ft)\.?\s.*$""", RegexOption.IGNORE_CASE)
    private val NOT_WORD = Regex("""[^\p{L}\p{M}\p{N}]+""")
    private val ACCENTS = Regex("""[\u0300-\u036f]""")
    private val REPEATS = Regex("""([a-z])\1+""")

    fun cleanTitle(title: String) = title.replace(EXTRA, "").replace(TAIL, "").replace(FEAT, "").trim().ifEmpty { title }

    /** Two ways to ask YouTube: a plain one, and one with more detail for when that finds nothing certain. */
    fun queries(s: Song): List<String> {
        val title = cleanTitle(s.title)
        val first = s.artists.firstOrNull().orEmpty()
        val more = if (s.artists.size > 1) s.artists.drop(1).take(2).joinToString(" ") else s.album.let { cleanTitle(it) }.takeIf { it != title }.orEmpty()
        return listOf("$title $first", "$title $first $more audio").map { it.replace(Regex("""\s+"""), " ").trim() }.distinct()
    }

    private fun plain(s: String) = Normalizer.normalize(s, Normalizer.Form.NFD).replace(ACCENTS, "").let { Normalizer.normalize(it, Normalizer.Form.NFC) }.lowercase().replace(NOT_WORD, " ").trim()
    private fun words(s: String) = plain(s).split(' ').filter { it.isNotEmpty() }
    /** "Aasmaan" and "asman" are the same word spelled by ear. */
    private fun sound(w: String) = w.replace(REPEATS, "$1")

    private fun alike(a: String, b: String): Boolean {
        val x = sound(a)
        val y = sound(b)
        if (x == y) return true
        if (minOf(x.length, y.length) < 5 || abs(x.length - y.length) > 1) return false
        var i = 0
        while (i < minOf(x.length, y.length) && x[i] == y[i]) i++
        val rest = if (x.length == y.length) x.drop(i + 1) == y.drop(i + 1) else if (x.length > y.length) x.drop(i + 1) == y.drop(i) else x.drop(i) == y.drop(i + 1)
        return rest
    }

    private fun titleScore(want: String, title: String): Double {
        val w = words(want)
        val c = words(title)
        if (w.isEmpty() || c.isEmpty()) return if (want.trim() == title.trim()) 1.0 else 0.0
        // Only on word boundaries, so that "Hell" is not found in "Hello".
        if (" ${w.joinToString(" ")} " in " ${c.joinToString(" ")} ") return 1.0
        if (w.joinToString("").length >= 6 && w.joinToString("") in c.joinToString("")) return .95
        return w.count { a -> c.any { alike(a, it) } }.toDouble() / w.size
    }

    private fun artistScore(artists: List<String>, t: Track): Double {
        val there = words("${t.artist} ${t.title}")
        val joined = there.joinToString("")
        artists.forEachIndexed { i, a ->
            val w = words(a)
            if (w.isEmpty()) return@forEachIndexed
            val whole = w.joinToString("")
            if ((whole.length >= 5 && whole in joined) || w.all { x -> there.any { alike(x, it) } }) return if (i == 0) 1.0 else .85
        }
        return 0.0
    }

    private fun versions(s: String) = " ${plain(s)} ".let { p -> VERSIONS.filterTo(HashSet()) { " $it " in p } }

    /** [ms] is 0 when the export has no length. */
    fun best(s: Song, found: List<Track>): Match {
        val want = cleanTitle(s.title)
        val mine = versions(s.title)
        val album = versions(s.album)
        var pick: Match = Match(Verdict.MISSING, null)
        var top = 0.0
        found.forEachIndexed { i, t ->
            val title = titleScore(want, t.title)
            val artist = artistScore(s.artists, t)
            val off = if (s.ms > 0 && t.duration > 0) abs(t.duration - s.ms / 1000.0) else null
            val time = when {
                off == null -> .6
                off <= 3 -> 1.0
                off <= 8 -> .85
                off <= 15 -> .6
                off <= 40 -> .2
                else -> 0.0
            }
            // A word like "live" may be part of the song's own name, or of the album it comes from.
            val clash = (versions(t.title) - mine - versions(want) - album).isNotEmpty() || (mine - versions(t.title)).isNotEmpty()
            val same = title >= .8 && (artist > 0 || s.artists.isEmpty())
            val verdict = when {
                same && !clash && (off == null || off <= 15) -> Verdict.FOUND
                off != null && off > 150 -> return@forEachIndexed
                same || (title >= .6 && artist > 0) || (title >= .8 && off != null && off <= 4) -> Verdict.UNSURE
                else -> return@forEachIndexed
            }
            val own = if (s.artists.any { plain(it) == plain(t.artist) }) .04 else 0.0
            val score = (if (verdict == Verdict.FOUND) 1.0 else 0.0) + .45 * title + .25 * artist + .3 * time - (if (clash) .3 else 0.0) + own - .006 * i
            if (score > top) { top = score; pick = Match(verdict, t) }
        }
        return pick
    }
}
