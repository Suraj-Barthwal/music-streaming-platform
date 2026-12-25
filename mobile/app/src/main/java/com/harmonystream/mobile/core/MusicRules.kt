package com.harmonystream.mobile.core

/** The recommendation rules from the web server's routes/music.ts, ported one to one. Pure functions, unit tested. */
object MusicRules {
    data class ShelfSpec(val id: String, val title: String, val query: String)

    val SHELVES = listOf(
        ShelfSpec("hits", "Today's top hits", "top new songs this week official audio"),
        ShelfSpec("chill", "Chill vibes", "chill acoustic songs official audio"),
        ShelfSpec("workout", "Workout energy", "gym song official music video"),
        ShelfSpec("throwback", "Throwback hits", "2000s throwback hits official audio"),
        ShelfSpec("party", "Party starters", "party dance songs official audio"),
    )

    /** Home's general shelves: the artist heard most, today's share of the picked interests, then a few for everyone. */
    fun browseShelves(topArtist: String?, interests: List<String>, day: Long): List<ShelfSpec> {
        val picks = Tastes.today(interests, day).filter { topArtist == null || !it.name.equals(topArtist, true) }
            .map { ShelfSpec("interest:${it.id}", if (it.group == Tastes.Group.ARTISTS) "More from ${it.name}" else it.name, it.query) }
        // The more there is of someone's own taste, the fewer general rows. This also keeps the number of searches level.
        val general = SHELVES.filter { s -> picks.none { it.id == "interest:${s.id}" } }.take(maxOf(1, SHELVES.size - picks.size))
        return listOfNotNull(topArtist?.let { ShelfSpec("for-you:$it", "More from $it", "$it best songs") }) + picks + general
    }

    // Search results are full of hour-long mixes and playlists; keep only single songs.
    private val MIX = Regex("""\b(playlist|mix|hours?|hrs?|compilation|jukebox|non[- ]?stop|full album|top \d+)\b""", RegexOption.IGNORE_CASE)

    fun isSong(t: Track) = t.duration in 90..480 && !MIX.containsMatchIn(t.title)

    fun shelfTracks(found: List<Track>) = found.filter(::isSong).distinctBy { it.videoId }.take(12)

    /** Songs in list order, at most [perArtist] each, skipping [exclude]. Chosen ids are added to [used]. */
    fun pick(tracks: List<Track>, count: Int, perArtist: Int, exclude: Set<String>, used: MutableSet<String> = mutableSetOf()): List<Track> {
        val out = mutableListOf<Track>()
        val per = mutableMapOf<String, Int>()
        for (t in tracks) {
            if (out.size >= count) break
            val c = per[t.artist] ?: 0
            if (!isSong(t) || t.videoId in exclude || t.videoId in used || c >= perArtist) continue
            per[t.artist] = c + 1
            used += t.videoId
            out += t
        }
        return out
    }

    /** Autoplay radio: a song's Mix, tidied. */
    fun radio(seedId: String, mix: List<Track>) = pick(mix, count = 25, perArtist = 5, exclude = setOf(seedId))

    data class Seed(val track: Track, val why: String)

    /** Up to four starting points: two recent likes first, then recent plays. */
    fun seeds(liked: List<Track>, played: List<Track>): List<Seed> =
        (liked.take(2).map { Seed(it, "liked") } + played.take(4).map { Seed(it, "played") }).distinctBy { it.track.videoId }.take(4)

    /** "Made for you" plus one shelf per seed. [mixes] lines up with [seeds]; [known] is what was already heard or liked. */
    fun feed(seeds: List<Seed>, mixes: List<List<Track>>, known: Set<String>): List<Shelf> {
        val exclude = known + seeds.map { it.track.videoId }
        val used = mutableSetOf<String>()
        val interleaved = (0 until 25).flatMap { i -> mixes.mapNotNull { it.getOrNull(i) } }
        val shelves = mutableListOf<Shelf>()
        val made = pick(interleaved, 20, 3, exclude, used)
        if (made.size >= 3) shelves += Shelf("feed-mix", "Made for you", made)
        seeds.forEachIndexed { i, s ->
            val tracks = pick(mixes[i], 12, 4, exclude, used)
            if (tracks.size >= 3) shelves += Shelf("feed-${s.track.videoId}", "Because you ${s.why} ${tidyTitle(s.track.title)}", tracks)
        }
        return shelves
    }

    /** The artist heard most often in the last 30 plays. */
    fun topArtist(recentPlays: List<Track>): String? =
        recentPlays.take(30).map { it.artist }.filter { it.isNotEmpty() && it != "Unknown artist" }
            .groupingBy { it }.eachCount().maxByOrNull { it.value }?.key

    fun tidyTitle(s: String): String =
        s.replace(Regex("""[(\[][^)\]]*[)\]]"""), "").replace(Regex("""\s+"""), " ").trim().ifEmpty { s }.take(48)
}
