import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { BadExport, namesSeen, readExport, Song } from "../src/lib/spotify/exportReader";
import { bestMatch } from "../src/lib/spotify/matcher";

// The columns Exportify really wrote on 25 December 2026.
const head = ["Track URI", "Track Name", "Artist URI(s)", "Artist Name(s)", "Album URI", "Album Name", "Album Artist URI(s)", "Album Artist Name(s)", "Album Release Date", "Album Image URL",
  "Disc Number", "Track Number", "Track Duration (ms)", "Track Preview URL", "Explicit", "Popularity", "ISRC", "Added By", "Added At"];
const row = (id: string, title: string, artists: string, ms: number) => [`spotify:track:${id}`, title, "", artists, "", "Album", "", "", "", "", "1", "1", `${ms}`, "", "false", "1", "", "", "2024-05-01T10:00:00Z"];
const csv = (rows: string[][]) => rows.map((r) => r.map((c) => `"${c.replaceAll('"', '""')}"`).join(",") + "\n").join("");
const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([n, t]) => [n, strToU8(t)])));
const song = (title: string, artists: string[], album: string, ms: number): Song => ({ title, artists, album, ms, addedAt: "", uri: "" });

describe("reading exports", () => {
  it("reads Exportify's ZIP with the playlists' real names", () => {
    const names = namesSeen(["Road Trip: 2024!"], ["Exporting Liked...", "Exporting Road Trip: 2024!...", "Exporting दिल से...", "Done!"]);
    const lists = readExport(zip({
      "liked.csv": csv([head, row("1", 'Say "Hi"\nnow', "Tyler\\, The Creator, Kali Uchis", 200_000)]),
      "road_trip_2024!.csv": csv([head, row("2", "B", "X", 1_000), row("1", "A", "Y", 2_000), row("2", "B", "X", 1_000)]),
      "दिल_से.csv": csv([head, row("3", "C", "Z", 3_000)]),
      "empty.csv": csv([head]),
      "saved_albums.csv": csv([["Album URI", "Album Name"], ["spotify:album:1", "An album"]]),
    }), "x.zip", names);
    expect(lists.map((l) => l.name)).toEqual(["Liked Songs", "Road Trip: 2024!", "दिल से"]);
    expect(lists[0].liked).toBe(true);
    expect(lists[0].songs[0]).toEqual({ title: 'Say "Hi"\nnow', artists: ["Tyler, The Creator", "Kali Uchis"], album: "Album", ms: 200_000, addedAt: "2024-05-01T10:00:00Z", uri: "spotify:track:1" });
    expect(lists[1].songs.map((s) => s.title)).toEqual(["B", "A"]);
  });

  it("reads Exportify in another language", () => {
    const [l] = readExport(strToU8(csv([head.map((_, i) => `स्तंभ ${i}`), row("1", "Song", "Artist", 5_000)])), "my_mix.csv");
    expect([l.name, l.songs[0].ms]).toEqual(["My mix", 5_000]);
  });

  it("reads Spotify's own download", () => {
    const lists = readExport(zip({
      "Spotify Account Data/Playlist1.json": '{"playlists":[{"name":"Gym","items":[{"track":{"trackName":"A","artistName":"X","albumName":"Q","trackUri":"spotify:track:1"},"episode":null,"addedDate":"2023-01-02"},{"track":null,"episode":{"episodeName":"Talk"}}]}]}',
      "Spotify Account Data/YourLibrary.json": '{"tracks":[{"artist":"Y","album":"Q","track":"B","uri":"spotify:track:2"}],"albums":[]}',
      "Spotify Account Data/Userdata.json": '{"email":"not read"}',
    }), "my_spotify_data.zip");
    expect(lists.map((l) => [l.name, l.songs.map((s) => s.title)])).toEqual([["Liked Songs", ["B"]], ["Gym", ["A"]]]);
  });

  it("reads ordinary CSV files", () => {
    const [semi] = readExport(strToU8('\uFEFFTitle;Artist;Duration\nHello;Adele;4:55\n"One; two";A, B;61\n'), "Best of.csv");
    expect(semi.name).toBe("Best of");
    expect(semi.songs.map((s) => s.ms)).toEqual([295_000, 61_000]);
    expect([semi.songs[1].title, semi.songs[1].artists]).toEqual(["One; two", ["A", "B"]]);
    expect(readExport(Uint8Array.from("title,artist\nCaf\xe9,X", (c) => c.charCodeAt(0)), "a.csv")[0].songs[0].title).toBe("Café");
    expect(readExport(strToU8("Track name,Artist name,Playlist name\na,b,P\nc,d,Q\n"), "a.csv").map((l) => l.name)).toEqual(["P", "Q"]);
  });

  it("says why a file is no good", () => {
    const fails = (f: Uint8Array | string, name: string, word: string) => {
      const run = () => readExport(typeof f === "string" ? strToU8(f) : f, name);
      expect(run).toThrow(BadExport);
      expect(run).toThrow(word);
    };
    fails("", "a.csv", "empty");
    fails("just some words", "a.csv", "Title");
    fails("name,price\nTea,3\n", "a.csv", "Artist");
    fails("PK this is not a zip", "a.zip", "damaged");
    fails('{"playlists": [{', "Playlist1.json", "damaged");
    fails(zip({ "photo.jpg": "x" }), "a.zip", "No songs");
    fails(Uint8Array.of(137, 80, 78, 71, 0, 0, 0, 13), "a.png", "isn't a ZIP or CSV");
    fails("title,artist\n", "a.csv", "No songs");
    const whole = zip({ "liked.csv": csv([head, ...Array.from({ length: 200 }, (_, i) => row(`${i}`, `Song ${i}`, "X", 1_000))]) });
    fails(whole.slice(0, whole.length / 2), "a.zip", "damaged");
    // A small ZIP that would unpack to something enormous.
    fails(zipSync({ "a.csv": new Uint8Array(61 * 1024 * 1024) }), "a.zip", "too big");
  });

  it("reads a library of twenty thousand songs", () => {
    const big = Object.fromEntries(Array.from({ length: 40 }, (_, p) => [`list_${p}.csv`, csv([head, ...Array.from({ length: 500 }, (_, i) => row(`${p}-${i}`, `Song ${i} of ${p}`, `Artist ${i}`, 200_000))])]));
    expect(readExport(zip(big), "a.zip").reduce((n, l) => n + l.songs.length, 0)).toBe(20_000);
  });
});

describe("matching songs", () => {
  const t = (title: string, artist: string, duration: number) => ({ videoId: title, title, artist, duration, thumbnail: "" });

  it("picks the right recording", () => {
    const s = song("After Hours", ["The Weeknd"], "After Hours", 361_000);
    const m = bestMatch(s, [t("The Weeknd - After Hours (live at SoFi Stadium)", "ATM", 361), t("After Hours (slowed + reverb)", "The Weeknd", 380), t("The Weeknd - After Hours (Audio)", "The Weeknd", 362)]);
    expect([m.verdict, m.track?.title]).toEqual(["FOUND", "The Weeknd - After Hours (Audio)"]);
    expect(bestMatch(s, [t("Completely Different", "Someone", 361)]).verdict).toBe("MISSING");
    expect(bestMatch(s, [t("After Hours (Live)", "The Weeknd", 361)]).verdict).toBe("UNSURE");
    expect(bestMatch(s, [t("After Hours", "The Weeknd", 280)]).verdict).toBe("UNSURE");
  });

  it("copes with spellings and extras", () => {
    const pairs: [Song, ReturnType<typeof t>][] = [
      [song('Tum Hi Ho (From "Aashiqui 2")', ["Mithoon", "Arijit Singh"], "", 262_000), t("Tum Hi Ho Aashiqui 2 Full Song | Arijit Singh", "T-Series", 263)],
      [song("Alag Aasmaan", ["Anuv Jain"], "", 212_000), t("ALAG ASMAN - Anuv Jain", "x", 213)],
      [song("Let Down - Remastered 2017", ["Radiohead"], "", 299_000), t("Let Down", "Radiohead", 300)],
      [song("Déjà Vu", ["Beyoncé"], "", 240_000), t("Beyonce - Deja Vu", "BeyonceVEVO", 241)],
      [song("तेरे बिना", ["A.R. Rahman"], "", 309_000), t("तेरे बिना", "AR Rahman", 309)],
      [song("Live Forever", ["Oasis"], "", 276_000), t("Live Forever", "Oasis", 277)],
    ];
    for (const [s, c] of pairs) expect([s.title, bestMatch(s, [c]).verdict]).toEqual([s.title, "FOUND"]);
  });
});
