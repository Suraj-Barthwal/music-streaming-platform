import { describe, expect, it } from "vitest";
import { newAccount, readProfile, repair } from "../src/lib/account";
import { browseShelves, seeds, topArtist } from "../src/lib/musicRules";
import { ALL, board, custom, find, Group, GROUPS, MAX, search, toggle, toIds, today } from "../src/lib/tastes";

describe("interests", () => {
  it("has unique ids and working links, and knows the ids of older accounts", () => {
    expect(new Set(ALL.map((t) => t.id)).size).toBe(ALL.length);
    for (const t of ALL) for (const r of t.related) expect(find(r) !== undefined && r !== t.id, `${t.id} -> ${r}`).toBe(true);
    for (const g of GROUPS) expect(ALL.filter((t) => t.group === g.id).length).toBeGreaterThan(g.shown / 2);
    const before = "bollywood punjabi haryanvi bhojpuri tamil telugu indian-indie desi-hip-hop 90s-bollywood ghazal sufi devotional pop hip-hop rnb rock metal indie edm house lofi k-pop latin afrobeats country jazz classical romantic sad acoustic";
    for (const id of before.split(" ")) expect(find(id), id).toBeDefined();
  });

  it("brings related choices closer", () => {
    const b = toggle(board([]), "punjabi", "LANGUAGES");
    expect(b.suggested.slice(0, 6)).toEqual(expect.arrayContaining(["punjabi-hip-hop", "bhangra", "karan-aujla"]));
    expect(b.groups.GENRES.slice(0, 5)).toEqual(expect.arrayContaining(["punjabi-hip-hop", "bhangra"]));
    expect(b.groups.ARTISTS.slice(0, 5)).toEqual(expect.arrayContaining(["karan-aujla", "diljit-dosanjh", "ap-dhillon"]));
  });

  it("never moves or hides a pick", () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const pick = <T,>(a: readonly T[]) => a[rnd(a.length)];
    for (let round = 0; round < 60; round++) {
      let b = board([]);
      for (let i = 0; i < 25; i++) {
        const strip = rnd(3) === 0;
        const g: Group = pick(GROUPS).id;
        const id = pick(strip ? b.suggested : b.groups[g]);
        const next = toggle(b, id, strip ? undefined : g);
        for (const { id: group } of [...GROUPS, { id: null }]) {
          const old = group ? b.groups[group] : b.suggested;
          const now = group ? next.groups[group] : next.suggested;
          for (const p of [...b.picked, id]) if (old.includes(p)) expect(now.indexOf(p)).toBe(old.indexOf(p));
          expect(new Set(now).size).toBe(now.length);
          if (group) expect(old.every((x) => now.includes(x))).toBe(true);
        }
        b = next;
      }
    }
  });

  it("shows saved picks, searches and adds own words", () => {
    const b = board(["yoasobi", "punjabi", "custom:Lucky Ali", "gone-in-this-version"]);
    expect(b.picked).toEqual(["yoasobi", "punjabi", "custom:Lucky Ali"]);
    expect(b.groups.ARTISTS.slice(0, 2)).toEqual(expect.arrayContaining(["yoasobi", "custom:Lucky Ali"]));
    expect(search("ar rahman")[0].id).toBe("ar-rahman");
    expect(custom(" punjabi ")).toBe("punjabi");
    expect(custom("lucky,  ali")).toBe("custom:Lucky Ali");
  });

  it("costs Home no more for many picks", () => {
    const all = ALL.slice(0, MAX).map((t) => t.id);
    expect(browseShelves("Adele", all, 20_000).length).toBeLessThanOrEqual(8);
    expect(new Set(Array.from({ length: 10 }, (_, d) => today(all, 20_000 + d).map((t) => t.id)).flat())).toEqual(new Set(all));
    expect(browseShelves(null, ["rock"], 1).map((s) => s.id).slice(0, 2)).toEqual(["interest:rock", "hits"]);
  });

  it("starts recommendations from likes and plays", () => {
    const t = (videoId: string, artist = "A") => ({ videoId, title: videoId, artist, duration: 200, thumbnail: "" });
    expect(seeds([t("1"), t("2"), t("3")], [t("2"), t("4"), t("5"), t("6")]).map((s) => s.id + s.why)).toEqual(["1liked", "2liked", "4played", "5played"]);
    expect(topArtist([t("1", "B"), t("2", "A"), t("3", "A"), t("4", "Unknown artist")])).toBe("A");
  });
});

describe("account details shared with the Android app", () => {
  it("reads the older web app's names as ids", () => {
    const old = ["Hindi", "Retro 90s", "Korean", "K-pop", "Sad songs", "Lo-fi", "Hip-hop", "A. R. Rahman", "Taylor Swift", "Stebin Ben", "hindi"];
    const ids = toIds(old);
    expect(ids).toEqual(["hindi", "90s-bollywood", "k-pop", "sad", "lofi", "hip-hop", "ar-rahman", "taylor-swift", "custom:Stebin Ben"]);
    expect(toIds(ids)).toEqual(ids);
    expect(toIds(["new-thing-from-later", 5, "", null])).toEqual(["new-thing-from-later"]);
    expect(toIds("no list")).toEqual([]);
  });

  it("knows every choice the older web app offered", () => {
    const offered = ["Hindi", "Punjabi", "English", "Tamil", "Telugu", "Malayalam", "Kannada", "Bengali", "Marathi", "Gujarati", "Haryanvi", "Bhojpuri", "Korean", "Spanish", "Arijit Singh", "Shreya Ghoshal", "Atif Aslam", "Pritam", "A. R. Rahman", "Diljit Dosanjh", "AP Dhillon", "Sidhu Moose Wala", "Badshah", "Honey Singh", "Jubin Nautiyal", "Neha Kakkar", "Darshan Raval", "Armaan Malik", "Sonu Nigam", "Kishore Kumar", "Lata Mangeshkar", "Mohammed Rafi", "Taylor Swift", "The Weeknd", "Drake", "Ed Sheeran", "Billie Eilish", "Dua Lipa", "Bruno Mars", "Coldplay", "BTS", "Imagine Dragons", "Bollywood", "Romantic", "Sad songs", "Party", "Lo-fi", "Hip-hop", "Pop", "Rock", "Indie", "EDM", "Devotional", "Ghazal", "Classical", "Retro 90s", "Workout", "Chill", "K-pop"];
    expect(offered.filter((n) => toIds([n])[0].startsWith("custom:"))).toEqual([]);
  });

  it("shows the setup once, whichever app finished it", () => {
    const step = (m: Record<string, unknown>) => readProfile(m).setup;
    expect(step({})).toBe("done"); // an account from before there was a setup
    expect(step({ setup: "interests" })).toBe("interests");
    expect(step({ setup: "spotify", onboarded: false })).toBe("spotify");
    expect(step({ setup: "done" })).toBe("done"); // finished on Android
    expect(step({ onboarded: true })).toBe("done"); // finished on the older web app
    expect(step({ onboarded: true, setup: "interests" })).toBe("done");
    expect(step({ onboarded: false, setup: "done" })).toBe("done");
    expect(newAccount("a")).toEqual({ username: "a", setup: "interests", onboarded: false });
  });

  it("brings both formats into step, and only when needed", () => {
    expect(repair({ onboarded: true, interests: ["Hindi"] })).toEqual({ interests: ["hindi"], setup: "done", onboarded: true });
    expect(repair({ setup: "done", interests: ["hindi"] })).toEqual({ setup: "done", onboarded: true });
    expect(repair({ setup: "done", onboarded: true, interests: ["hindi"] })).toBeNull();
  });
});
