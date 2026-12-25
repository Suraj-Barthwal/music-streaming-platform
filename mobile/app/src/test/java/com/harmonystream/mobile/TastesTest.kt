package com.harmonystream.mobile

import com.harmonystream.mobile.core.MusicRules
import com.harmonystream.mobile.core.Tastes
import com.harmonystream.mobile.core.Tastes.Group
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

class TastesTest {
    @Test fun idsAreUniqueLinksWorkAndOldAccountsKeepTheirPicks() {
        assertEquals(Tastes.ALL.size, Tastes.ALL.map { it.id }.toSet().size)
        for (t in Tastes.ALL) for (r in t.related) assertTrue("${t.id} -> $r", Tastes.find(r) != null && r != t.id)
        for (g in Group.entries) assertTrue(g.name, Tastes.ALL.count { it.group == g } > g.shown / 2)
        val before = "bollywood punjabi haryanvi bhojpuri tamil telugu indian-indie desi-hip-hop 90s-bollywood ghazal sufi devotional pop hip-hop rnb rock metal indie edm house lofi k-pop latin afrobeats country jazz classical romantic sad acoustic"
        for (id in before.split(' ')) assertTrue(id, Tastes.find(id) != null)
    }

    @Test fun punjabiBringsItsOwnMusicCloser() {
        val b = Tastes.board(emptyList()).toggle("punjabi", Group.LANGUAGES)
        assertTrue(b.suggested.toString(), b.suggested.take(6).containsAll(listOf("punjabi-hip-hop", "bhangra", "karan-aujla")))
        assertTrue(b.groups.getValue(Group.GENRES).take(5).containsAll(listOf("punjabi-hip-hop", "bhangra")))
        assertTrue(b.groups.getValue(Group.ARTISTS).take(5).containsAll(listOf("karan-aujla", "diljit-dosanjh", "ap-dhillon")))
    }

    @Test fun nothingPickedEverMovesOrDisappears() {
        val rnd = Random(7)
        repeat(300) {
            var b = Tastes.board(emptyList())
            repeat(25) {
                val fromStrip = rnd.nextInt(3) == 0
                val g = Group.entries.random(rnd)
                val id = (if (fromStrip) b.suggested else b.groups.getValue(g)).random(rnd)
                val next = b.toggle(id, if (fromStrip) null else g)
                for ((group, before) in b.groups + (null to b.suggested)) {
                    val after = if (group == null) next.suggested else next.groups.getValue(group)
                    for (p in b.picked) if (p in before) assertEquals("$p after $id", before.indexOf(p), after.indexOf(p))
                    if (id in before) assertEquals("$id itself", before.indexOf(id), after.indexOf(id))
                    assertEquals("no repeats", after.size, after.toSet().size)
                    assertTrue("nothing vanishes", group == null || after.containsAll(before))
                }
                b = next
            }
        }
    }

    @Test fun savedPicksAreShownSelected() {
        val b = Tastes.board(listOf("yoasobi", "punjabi", "custom:Lucky Ali", "gone-in-this-version"))
        assertEquals(listOf("yoasobi", "punjabi", "custom:Lucky Ali"), b.picked)
        assertTrue(b.groups.getValue(Group.ARTISTS).take(2).containsAll(listOf("yoasobi", "custom:Lucky Ali")))
    }

    @Test fun searchAndOwnWords() {
        assertEquals("krsna", Tastes.search("krs").firstOrNull()?.id ?: Tastes.search("kr\$na").first().id)
        assertEquals("ar-rahman", Tastes.search("ar rahman").first().id)
        assertEquals("punjabi", Tastes.custom(" punjabi "))
        assertEquals("custom:Lucky Ali", Tastes.custom("Lucky,  Ali"))
        assertEquals("custom:Lucky Ali", Tastes.custom("lucky ali"))
    }

    @Test fun manyPicksCostHomeNoMoreThanAFew() {
        val all = Tastes.ALL.map { it.id }.take(Tastes.MAX)
        assertTrue(MusicRules.browseShelves("Adele", all, 20_000).size <= 8)
        assertEquals("every pick gets its turn", all.toSet(), (0L..9L).flatMap { d -> Tastes.today(all, 20_000 + d).map { it.id } }.toSet())
        assertEquals(listOf("interest:rock", "hits"), MusicRules.browseShelves(null, listOf("rock"), 1).map { it.id }.take(2))
        assertEquals(1, MusicRules.browseShelves(null, listOf("workout"), 1).count { "gym" in it.query })
    }
}
