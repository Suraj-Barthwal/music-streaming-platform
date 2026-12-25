package com.harmonystream.mobile

import com.harmonystream.mobile.core.Track
import com.harmonystream.mobile.spotify.BadExport
import com.harmonystream.mobile.spotify.ExportReader
import com.harmonystream.mobile.spotify.Matcher
import com.harmonystream.mobile.spotify.Matcher.Verdict
import com.harmonystream.mobile.spotify.Song
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

class ExportReaderTest {
    @get:Rule val tmp = TemporaryFolder()

    // The columns Exportify really wrote on 25 December 2026.
    private val head = listOf("Track URI", "Track Name", "Artist URI(s)", "Artist Name(s)", "Album URI", "Album Name", "Album Artist URI(s)", "Album Artist Name(s)", "Album Release Date", "Album Image URL",
        "Disc Number", "Track Number", "Track Duration (ms)", "Track Preview URL", "Explicit", "Popularity", "ISRC", "Added By", "Added At")
    private fun row(id: String, title: String, artists: String, ms: Int) = listOf("spotify:track:$id", title, "", artists, "", "Album", "", "", "", "", "1", "1", "$ms", "", "false", "1", "", "", "2024-05-01T10:00:00Z")
    private fun csv(rows: List<List<String>>) = rows.joinToString("") { r -> r.joinToString(",") { "\"" + it.replace("\"", "\"\"") + "\"" } + "\n" }
    private fun file(bytes: ByteArray): File = tmp.newFile().apply { writeBytes(bytes) }
    private fun file(text: String) = file(text.toByteArray())
    private fun zip(vararg files: Pair<String, String>): File = tmp.newFile().also { f -> ZipOutputStream(f.outputStream()).use { z -> files.forEach { (n, t) -> z.putNextEntry(ZipEntry(n)); z.write(t.toByteArray()) } } }

    @Test fun exportifyZip() {
        val names = ExportReader.names(listOf("Road Trip: 2024!"), listOf("Exporting Liked...", "Exporting Road Trip: 2024!...", "Exporting दिल से...", "Done!"))
        val lists = ExportReader.read(zip(
            "liked.csv" to csv(listOf(head, row("1", "Say \"Hi\"\nnow", "Tyler\\, The Creator, Kali Uchis", 200_000))),
            "road_trip_2024!.csv" to csv(listOf(head, row("2", "B", "X", 1_000), row("1", "A", "Y", 2_000), row("2", "B", "X", 1_000))),
            "दिल_से.csv" to csv(listOf(head, row("3", "C", "Z", 3_000))),
            "empty.csv" to csv(listOf(head)),
            "saved_albums.csv" to csv(listOf(listOf("Album URI", "Album Name"), listOf("spotify:album:1", "An album"))),
        ), "x.zip", names)
        assertEquals(listOf("Liked Songs", "Road Trip: 2024!", "दिल से"), lists.map { it.name })
        assertTrue(lists[0].liked)
        assertEquals(Song("Say \"Hi\"\nnow", listOf("Tyler, The Creator", "Kali Uchis"), "Album", 200_000, "2024-05-01T10:00:00Z", "spotify:track:1"), lists[0].songs[0])
        assertEquals("order kept, repeats dropped", listOf("B", "A"), lists[1].songs.map { it.title })
    }

    @Test fun exportifyInAnotherLanguage() {
        val lists = ExportReader.read(file(csv(listOf(head.mapIndexed { i, _ -> "स्तंभ $i" }, row("1", "Song", "Artist", 5_000)))), "my_mix.csv")
        assertEquals("My mix", lists.single().name)
        assertEquals(5_000L, lists.single().songs.single().ms)
    }

    @Test fun spotifysOwnDownload() {
        val lists = ExportReader.read(zip(
            "Spotify Account Data/Playlist1.json" to """{"playlists":[{"name":"Gym","items":[{"track":{"trackName":"A","artistName":"X","albumName":"Q","trackUri":"spotify:track:1"},"episode":null,"addedDate":"2023-01-02"},{"track":null,"episode":{"episodeName":"Talk"}}]}]}""",
            "Spotify Account Data/YourLibrary.json" to """{"tracks":[{"artist":"Y","album":"Q","track":"B","uri":"spotify:track:2"}],"albums":[]}""",
            "Spotify Account Data/Userdata.json" to """{"email":"not read"}""",
        ), "my_spotify_data.zip")
        assertEquals(listOf("Liked Songs" to "B", "Gym" to "A"), lists.map { it.name to it.songs.single().title })
    }

    @Test fun ordinaryCsvFiles() {
        val semicolons = ExportReader.read(file("\uFEFFTitle;Artist;Duration\nHello;Adele;4:55\n\"One; two\";A, B;61\n"), "Best of.csv").single()
        assertEquals("Best of", semicolons.name)
        assertEquals(listOf(295_000L, 61_000L), semicolons.songs.map { it.ms })
        assertEquals("One; two" to listOf("A", "B"), semicolons.songs[1].let { it.title to it.artists })
        assertEquals("Café", ExportReader.read(file("title,artist\nCafé,X".toByteArray(charset("windows-1252"))), "a.csv").single().songs.single().title)
        assertEquals(listOf("P", "Q"), ExportReader.read(file("Track name,Artist name,Playlist name\na,b,P\nc,d,Q\n"), "a.csv").map { it.name })
    }

    @Test fun badFilesSayWhy() {
        fun fails(f: File, name: String, word: String) = assertThrows(BadExport::class.java) { ExportReader.read(f, name) }.let { assertTrue(it.message, word in it.message!!) }
        fails(file(""), "a.csv", "empty")
        fails(file("just some words"), "a.csv", "Title")
        fails(file("name,price\nTea,3\n"), "a.csv", "Artist")
        fails(file("PK this is not a zip"), "a.zip", "damaged")
        fails(file("{\"playlists\": [{"), "Playlist1.json", "damaged")
        fails(zip("photo.jpg" to "x"), "a.zip", "No songs")
        fails(file(byteArrayOf(-119, 80, 78, 71, 0, 0, 0, 13)), "a.png", "isn't a ZIP or CSV")
        fails(file("title,artist\n"), "a.csv", "No songs")
        val whole = zip("liked.csv" to csv(listOf(head) + List(200) { row("$it", "Song $it", "X", 1_000) })).readBytes()
        fails(file(whole.copyOf(whole.size / 2)), "a.zip", "damaged")
    }

    @Test fun aLibraryOfTwentyThousandSongsIsRead() {
        val big = (0 until 40).map { p -> "list_$p.csv" to csv(listOf(head) + List(500) { row("$p-$it", "Song $it of $p", "Artist $it", 200_000) }) }
        assertEquals(20_000, ExportReader.read(zip(*big.toTypedArray()), "a.zip").sumOf { it.songs.size })
    }

    // ---- Matching ----

    private fun t(title: String, artist: String, s: Int) = Track(title, title, artist, s)

    @Test fun theRightRecordingWins() {
        val s = Song("After Hours", listOf("The Weeknd"), "After Hours", 361_000)
        val m = Matcher.best(s, listOf(t("The Weeknd - After Hours (live at SoFi Stadium)", "ATM", 361), t("After Hours (slowed + reverb)", "The Weeknd", 380), t("The Weeknd - After Hours (Audio)", "The Weeknd", 362)))
        assertEquals(Verdict.FOUND to "The Weeknd - After Hours (Audio)", m.verdict to m.track?.title)
        assertEquals(Verdict.MISSING, Matcher.best(s, listOf(t("Completely Different", "Someone", 361))).verdict)
        assertEquals("only a live version", Verdict.UNSURE, Matcher.best(s, listOf(t("After Hours (Live)", "The Weeknd", 361))).verdict)
        assertEquals("another length", Verdict.UNSURE, Matcher.best(s, listOf(t("After Hours", "The Weeknd", 280))).verdict)
    }

    @Test fun spellingsAndExtras() {
        fun found(s: Song, c: Track) = assertEquals("${s.title} / ${c.title}", Verdict.FOUND, Matcher.best(s, listOf(c)).verdict)
        found(Song("Tum Hi Ho (From \"Aashiqui 2\")", listOf("Mithoon", "Arijit Singh"), "", 262_000), t("Tum Hi Ho Aashiqui 2 Full Song | Arijit Singh", "T-Series", 263))
        found(Song("Alag Aasmaan", listOf("Anuv Jain"), "", 212_000), t("ALAG ASMAN - Anuv Jain", "x", 213))
        found(Song("Let Down - Remastered 2017", listOf("Radiohead"), "", 299_000), t("Let Down", "Radiohead", 300))
        found(Song("Déjà Vu", listOf("Beyoncé"), "", 240_000), t("Beyonce - Deja Vu", "BeyonceVEVO", 241))
        found(Song("तेरे बिना", listOf("A.R. Rahman"), "", 309_000), t("तेरे बिना", "AR Rahman", 309))
        found(Song("Live Forever", listOf("Oasis"), "", 276_000), t("Live Forever", "Oasis", 277))
    }
}
