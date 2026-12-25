package com.harmonystream.mobile

import com.harmonystream.mobile.core.MusicRules
import com.harmonystream.mobile.core.Track
import com.harmonystream.mobile.core.fmtTime
import com.harmonystream.mobile.yt.YtDlpUpdater
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MusicRulesTest {
    private fun t(id: String, artist: String = "a$id", duration: Int = 200, title: String = "Song $id") = Track(id, title, artist, duration)

    @Test fun onlySingleSongsPass() {
        assertTrue(MusicRules.isSong(t("1")))
        assertFalse(MusicRules.isSong(t("1", duration = 89)))
        assertFalse(MusicRules.isSong(t("1", duration = 481)))
        for (title in listOf("Best Mix 2024", "Top 50 hits", "2 hours of rain", "Non-stop party", "Love jukebox")) assertFalse(title, MusicRules.isSong(t("1", title = title)))
        assertTrue(MusicRules.isSong(t("1", title = "Mixed Emotions")))
    }

    @Test fun radioSkipsTheSeedAndCapsEachArtistAtFive() {
        val mix = listOf(t("seed", "x")) + (1..8).map { t("x$it", "x") } + t("y1", "y") + t("y1", "y")
        assertEquals(listOf("x1", "x2", "x3", "x4", "x5", "y1"), MusicRules.radio("seed", mix).map { it.videoId })
    }

    @Test fun seedsAreTwoLikesThenPlaysWithoutRepeats() {
        val seeds = MusicRules.seeds(listOf(t("l1"), t("l2"), t("l3")), listOf(t("l1"), t("p1"), t("p2")))
        assertEquals(listOf("l1" to "liked", "l2" to "liked", "p1" to "played", "p2" to "played"), seeds.map { it.track.videoId to it.why })
    }

    @Test fun feedNeverRepeatsASongOrSuggestsAKnownOne() {
        val seeds = MusicRules.seeds(listOf(t("l1", title = "Hello (Official Video) [4K]")), listOf(t("p1")))
        val mixes = listOf((1..25).map { t("m$it") }, (20..44).map { t("m$it") })
        val shelves = MusicRules.feed(seeds, mixes, known = setOf("m1"))
        val ids = shelves.flatMap { s -> s.tracks.map { it.videoId } }
        assertEquals(ids.size, ids.toSet().size)
        assertFalse("m1" in ids)
        assertEquals("Made for you", shelves[0].title)
        assertEquals("Because you liked Hello", shelves[1].title)
    }

    @Test fun topArtistIgnoresUnknown() {
        assertEquals("b", MusicRules.topArtist(listOf(t("1", "Unknown artist"), t("2", "Unknown artist"), t("3", "b"))))
        assertEquals(null, MusicRules.topArtist(emptyList()))
    }

    @Test fun formatsTimeLikeTheWebApp() {
        assertEquals("0:00", fmtTime(-3))
        assertEquals("3:07", fmtTime(187))
        assertEquals("61:01", fmtTime(3661))
    }

    @Test fun comparesYtDlpVersionsAsNumbers() {
        assertTrue(YtDlpUpdater.newer("2027.1.3", "2026.12.12"))
        assertTrue(YtDlpUpdater.newer("2026.12.12.1", "2026.12.12"))
        assertFalse(YtDlpUpdater.newer("2026.12.12", "2026.12.12"))
        assertFalse(YtDlpUpdater.newer("2026.9.30", "2026.12.12"))
    }

}
