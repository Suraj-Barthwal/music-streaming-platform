import { strToU8 } from "fflate";
import { beforeEach, describe, expect, it } from "vitest";
import type { Track } from "../src/api";
import { counts, createImporter, ImportJob, ImportRepo, toCheck } from "../src/lib/spotify/importer";

const t = (videoId: string, title: string, duration = 201): Track => ({ videoId, title, artist: "Artist", duration, thumbnail: "" });

/** A stand-in for the library, as strict as the real tables: adding a song twice to a playlist is an error. */
function setup() {
  const playlists = new Map<number, { name: string; note: string; songs: Map<string, { track: Track; position: number }> }>();
  const likes = new Map<string, { track: Track; at: string }>();
  const disk = new Map<string, string>();
  const state = { broken: false, searches: 0 };
  const net = async <T,>(f: () => T): Promise<T> => {
    await new Promise((r) => setImmediate(r));
    if (state.broken) throw new Error("offline");
    return f();
  };
  const inOrder = (id: number) => [...playlists.get(id)!.songs.values()].sort((a, b) => a.position - b.position).map((s) => s.track);
  const repo: ImportRepo = {
    likes: () => net(() => [...likes.values()].sort((a, b) => (a.at < b.at ? 1 : -1)).map((l) => l.track)),
    likeAll: (songs) => net(() => songs.forEach((s) => { if (!likes.has(s.track.videoId)) likes.set(s.track.videoId, s); })),
    unlike: (id) => net(() => void likes.delete(id)),
    exists: (id) => net(() => playlists.has(id)),
    imported: (name, note) => net(() => [...playlists].find(([, p]) => p.name === name && p.note === note)?.[0] ?? null),
    create: (name, note) => net(() => { playlists.set(playlists.size + 1, { name, note, songs: new Map() }); return playlists.size; }),
    tracks: (id) => net(() => inOrder(id)),
    addAll: (id, songs) => net(() => songs.forEach((s) => { const p = playlists.get(id)!.songs; if (p.has(s.track.videoId)) throw new Error("duplicate"); p.set(s.track.videoId, s); })),
    remove: (id, v) => net(() => void playlists.get(id)!.songs.delete(v)),
  };
  /** "YouTube": finds "Song N", except that every 50th is missing and every 40th only exists live. */
  const find = (q: string) => net(() => {
    state.searches++;
    const n = /Song (\w+)/.exec(q)?.[1] ?? "";
    const i = parseInt(n) || 1;
    return i % 50 === 0 ? [] : i % 40 === 0 ? [t(`live${n}`, `Song ${n} (Live)`, 200)] : [t(`id${n}`, `Song ${n}`)];
  });
  const importer = () => createImporter({
    repo, find, refresh: () => {}, toast: () => {}, waits: [20],
    storage: {
      load: async (u) => JSON.parse(disk.get(u) ?? "null") as ImportJob | null,
      save: async (u, j) => { if (j) disk.set(u, JSON.stringify(j)); else disk.delete(u); },
    },
  });
  return { playlists, likes, disk, state, repo, importer, ids: (id: number) => inOrder(id).map((s) => s.videoId) };
}
type Importer = ReturnType<ReturnType<typeof setup>["importer"]>;

const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const csv = (n: number, date = false) => "Title,Artist,Duration,Date added\n" + range(n).map((i) => `Song ${i},Artist,200,${date ? `2024-01-${String(28 - i).padStart(2, "0")}T00:00:00Z` : ""}\n`).join("");
const until = (imp: Importer, ok: (s: ReturnType<Importer["store"]["getState"]>) => boolean) =>
  new Promise<ImportJob>((done, fail) => {
    const timer = setTimeout(() => fail(new Error("took too long")), 15_000);
    const look = () => { const s = imp.store.getState(); if (ok(s)) { clearTimeout(timer); stop(); done(s.job!); } };
    const stop = imp.store.subscribe(look);
    look();
  });
const finish = (imp: Importer) => until(imp, (s) => s.job?.phase === "DONE");

describe("importing from Spotify", () => {
  let s: ReturnType<typeof setup>;
  let imp: Importer;
  beforeEach(async () => {
    s = setup();
    imp = s.importer();
    await imp.setUser("u1");
  });

  it("keeps names and order, reports what is missing, and doubles nothing", async () => {
    await imp.open(strToU8(csv(100)), "Road Trip.csv");
    imp.start();
    const j = await finish(imp);
    expect([...s.playlists.values()].map((p) => p.name)).toEqual(["Road Trip"]);
    expect(s.ids(1)).toEqual(range(100).filter((i) => i % 50).map((i) => (i % 40 ? `id${i}` : `live${i}`)));
    expect(counts(j)).toEqual({ total: 100, looked: 100, matched: 98 });
    const check = toCheck(j);
    expect(check.map((c) => c.song.title)).toEqual(["Song 50", "Song 100", "Song 40", "Song 80"]);

    // Fixing puts the right song in the same place.
    expect(await imp.fix(check[2].song, t("right", "Song 40"))).toBe(true);
    expect(s.playlists.get(1)!.songs.get("right")!.position).toBe(39);
    expect(s.playlists.get(1)!.songs.has("live40")).toBe(false);
    await imp.fix(check[0].song, t("found50", "Song 50"));
    expect(s.playlists.get(1)!.songs.get("found50")!.position).toBe(49);
    imp.keep(check[3].song);
    expect(toCheck(imp.store.getState().job!).map((c) => c.song.title)).toEqual(["Song 100"]);

    // Again here, then on another computer.
    const before = s.ids(1);
    await imp.open(strToU8(csv(100)), "Road Trip.csv");
    imp.start();
    await finish(imp);
    s.disk.clear();
    const other = s.importer();
    await other.setUser("u1");
    await other.open(strToU8(csv(100)), "Road Trip.csv");
    other.start();
    await finish(other);
    expect(s.playlists.size).toBe(1);
    expect(s.ids(1)).toEqual(before);
  });

  it("keeps the order of Liked Songs", async () => {
    await imp.open(strToU8(csv(27, true)), "liked.csv");
    imp.start();
    await finish(imp);
    expect((await s.repo.likes()).map((x) => x.videoId)).toEqual(range(27).map((i) => `id${i}`));
    expect(s.playlists.size).toBe(0);
  });

  it("carries on after a restart and without internet", async () => {
    await imp.open(strToU8(csv(600)), "Big.csv");
    imp.start();
    await until(imp, (x) => counts(x.job!).looked > 100);
    s.state.broken = true;
    await until(imp, (x) => x.waiting !== null);
    await imp.setUser(null); // the app closes
    s.state.broken = false;
    const searched = s.state.searches;
    imp = s.importer();
    await imp.setUser("u1"); // and is opened again
    const j = await finish(imp);
    expect(counts(j).looked).toBe(600);
    expect(s.playlists.size).toBe(1);
    expect(s.ids(1).length).toBe(588);
    expect(s.state.searches - searched).toBeLessThan(560); // the first hundred were not searched again
  });

  it("imports only what was chosen, and can pause", async () => {
    await imp.open(strToU8("Title,Artist,Duration,Playlist name\n" + range(400).map((i) => `Song ${i},Artist,200,${i <= 300 ? "Yes" : "No"}\n`).join("")), "all.csv");
    imp.choose(1, false);
    imp.start();
    await until(imp, (x) => counts(x.job!).looked > 30);
    await imp.pause();
    const paused = imp.store.getState().job!;
    expect(paused.phase).toBe("PAUSED");
    const at = counts(paused).looked;
    await new Promise((r) => setTimeout(r, 50));
    expect(counts(imp.store.getState().job!).looked).toBe(at);
    imp.start();
    await finish(imp);
    expect([...s.playlists.values()].map((p) => p.name)).toEqual(["Yes"]);
    expect(s.ids(1).length).toBe(294);
  });

  it("handles a large library", async () => {
    await imp.open(strToU8("Title,Artist,Duration,Playlist name\n" + range(5_000).map((i) => `Song ${i}q,Artist,200,${i < 2_500 ? "Huge" : `List ${i % 10}`}\n`).join("")), "all.csv");
    imp.start();
    expect(counts(await finish(imp)).looked).toBe(5_000);
    expect(s.playlists.size).toBe(11);
  });

  it("refuses bad files, and a second file while one is importing", async () => {
    await imp.open(strToU8("hello there"), "notes.csv");
    expect(imp.store.getState()).toMatchObject({ job: null, reading: false, problem: expect.stringContaining("Title") });
    await imp.open(strToU8(csv(600)), "Big.csv");
    imp.start();
    await imp.open(strToU8(csv(5)), "x.csv");
    expect(imp.store.getState().problem).toContain("already running");
    await imp.setUser(null);
  });

  it("keeps two people's imports apart", async () => {
    await imp.open(strToU8(csv(5)), "Mine.csv");
    await imp.setUser("u2");
    expect(imp.store.getState().job).toBeNull();
    await imp.setUser("u1");
    expect(imp.store.getState().job?.lists[0].name).toBe("Mine");
  });
});
