import { createStore } from "zustand/vanilla";
import type { Track } from "../../api";
import { cleanTitle } from "../cleanTitle";
import { BadExport, readExport, Song, songKey } from "./exportReader";
import { bestMatch, Match, matchTitle, queries, Verdict } from "./matcher";

export type Phase = "CHOOSING" | "RUNNING" | "PAUSED" | "DONE";

/** `checked` is true once the user has said the match is right, or picked another song. */
export interface Found {
  verdict: Verdict;
  track: Track | null;
  checked?: boolean;
}
export interface ImportList {
  name: string;
  liked: boolean;
  songs: Song[];
  chosen: boolean;
  playlistId?: number;
  done: boolean;
}
/** Everything about one import. Saved on this computer as it goes, so it carries on after a restart. */
export interface ImportJob {
  phase: Phase;
  lists: ImportList[];
  found: Record<string, Found>;
  startedAt: number;
}

export const NOTE = "Imported from Spotify"; // marks a playlist as imported, so importing again adds to it instead of making a second one
const CHUNK = 16;
const WAITS = [4_000, 10_000, 30_000, 60_000, 180_000];

const wanted = (j: ImportJob) => new Map(j.lists.filter((l) => l.chosen).flatMap((l) => l.songs.map((s) => [songKey(s), s] as const)));
export function counts(j: ImportJob) {
  let total = 0, looked = 0, matched = 0;
  for (const k of wanted(j).keys()) {
    total++;
    const f = j.found[k];
    if (f) looked++;
    if (f?.track) matched++;
  }
  return { total, looked, matched };
}
/** Songs the user may want to fix: not found first, then the doubtful ones. */
export const toCheck = (j: ImportJob): { song: Song; found: Found }[] =>
  [...wanted(j)].flatMap(([k, song]) => {
    const found = j.found[k];
    return found && found.verdict !== "FOUND" && !found.checked ? [{ song, found }] : [];
  }).sort((a, b) => Number(!!a.found.track) - Number(!!b.found.track));
export const songCount = (n: number) => `${n.toLocaleString("en")} ${n === 1 ? "song" : "songs"}`;
export function summary(j: ImportJob) {
  const { total, matched } = counts(j);
  return !total ? "Nothing to import" : matched === total ? `All ${songCount(total)} found` : `${matched.toLocaleString("en")} of ${songCount(total)} found`;
}

export interface Placed {
  track: Track;
  position: number;
}
/** What the import needs from the user's library. */
export interface ImportRepo {
  likes(): Promise<Track[]>;
  likeAll(songs: { track: Track; at: string }[]): Promise<void>;
  unlike(videoId: string): Promise<void>;
  exists(id: number): Promise<boolean>;
  imported(name: string, note: string): Promise<number | null>;
  create(name: string, note: string): Promise<number>;
  tracks(id: number): Promise<Track[]>;
  addAll(id: number, songs: Placed[]): Promise<void>;
  remove(id: number, videoId: string): Promise<void>;
}
export interface ImportDeps {
  repo: ImportRepo;
  /** Asks YouTube. Results keep their full titles, because words like "live" matter here. */
  find(query: string): Promise<Track[]>;
  storage: { load(user: string): Promise<ImportJob | null>; save(user: string, job: ImportJob | null): Promise<void> };
  /** The library changed: show the new playlists and likes. */
  refresh(): void;
  toast(text: string): void;
  /** Waits longer each time something fails; tests make it short. */
  waits?: number[];
  /** Only one window may import at a time. Resolves false when another one is at it. */
  alone?<T>(user: string, work: () => Promise<T>): Promise<T | false>;
}

export interface ImportState {
  job: ImportJob | null;
  reading: boolean;
  /** Why the last file could not be used. */
  problem: string | null;
  /** Set while a running import cannot get on, for example without internet. */
  waiting: string | null;
}

class Stopped extends Error {}

/** Turns an export into playlists and likes, looking songs up in the background. Anything the user plays goes first. */
export function createImporter(deps: ImportDeps) {
  const store = createStore<ImportState>(() => ({ job: null, reading: false, problem: null, waiting: null }));
  const get = store.getState;
  const set = store.setState;
  const setJob = (change: (j: ImportJob) => ImportJob) => set((s) => (s.job ? { job: change(s.job) } : s));

  let user: string | null = null;
  let stop: AbortController | null = null;
  let work: Promise<void> = Promise.resolve();

  let writing: Promise<unknown> = Promise.resolve();
  const save = () => {
    const id = user;
    if (!id) return Promise.resolve();
    // A full disk, say: the import goes on, but could not resume after a restart.
    return (writing = writing.then(() => deps.storage.save(id, get().job)).catch((e) => console.warn("[import] could not save", e))) as Promise<void>;
  };
  const halt = async () => {
    stop?.abort();
    await work;
  };
  const pauseFor = (ms: number, signal: AbortSignal) =>
    new Promise<void>((ok) => {
      const t = setTimeout(ok, ms);
      signal.addEventListener("abort", () => { clearTimeout(t); ok(); }, { once: true });
    });

  /** Called when someone logs in or out. An import that was under way when the app closed carries on. */
  async function setUser(id: string | null) {
    if (id === user) return;
    user = id;
    stop?.abort();
    set({ job: null, waiting: null, problem: null });
    await work;
    if (!id || user !== id) return;
    const job = await deps.storage.load(id).catch(() => null);
    if (user !== id || get().job) return;
    set({ job });
    if (job?.phase === "RUNNING") run();
  }

  // ---- Reading a file ----

  async function open(file: Uint8Array | Blob, name: string, names: string[] = []) {
    set({ reading: true, problem: null });
    try {
      if (get().job?.phase === "RUNNING") throw new BadExport("An import is already running. Wait for it to finish, or stop it first.");
      await new Promise((r) => setTimeout(r, 30)); // let the page show that it is reading
      if (file instanceof Blob && file.size > 100 * 1024 * 1024) throw new BadExport("This file is too big. Choose the ZIP or CSV with your playlists.");
      const lists = readExport(file instanceof Blob ? new Uint8Array(await file.arrayBuffer()) : file, name, names);
      const old = get().job;
      // What an earlier import found still holds, so running it again is quick and adds nothing twice.
      const found = Object.fromEntries(Object.entries(old?.found ?? {}).filter(([, f]) => f.track && (f.checked || f.verdict === "FOUND")));
      set({
        job: {
          phase: "CHOOSING", startedAt: 0, found,
          lists: lists.map((l) => ({ ...l, chosen: true, done: false, playlistId: old?.lists.find((o) => !l.liked && !o.liked && o.name === l.name)?.playlistId })),
        },
      });
      await save();
    } catch (e) {
      if (!(e instanceof BadExport)) console.warn("[import] could not read the export", e);
      set({ problem: e instanceof BadExport ? e.message : "This file couldn't be read. Export it again and retry." });
    } finally {
      set({ reading: false });
    }
  }

  // ---- Choosing and controlling ----

  const choose = (index: number, chosen: boolean) => setJob((j) => ({ ...j, lists: j.lists.map((l, i) => (i === index ? { ...l, chosen } : l)) }));
  const chooseAll = (chosen: boolean) => setJob((j) => ({ ...j, lists: j.lists.map((l) => ({ ...l, chosen })) }));

  function start() {
    const j = get().job;
    if (!j || j.phase === "RUNNING" || !j.lists.some((l) => l.chosen)) return;
    set({ job: { ...j, phase: "RUNNING", startedAt: j.phase === "PAUSED" ? j.startedAt : Date.now(), lists: j.lists.map((l) => ({ ...l, done: false })) } });
    run();
  }

  async function pause() {
    await halt();
    setJob((j) => (j.phase === "RUNNING" ? { ...j, phase: "PAUSED" } : j));
    set({ waiting: null });
    await save();
  }

  /** Forget a file that was not imported, or a finished import's report. Playlists stay. */
  function close() {
    set((s) => ({ problem: null, job: s.job?.phase === "RUNNING" ? s.job : null }));
    void save();
  }

  // ---- Importing ----

  function run() {
    const mine = (stop = new AbortController());
    const before = work;
    const id = user!;
    const go = async () => {
      await save();
      const waits = deps.waits ?? WAITS;
      for (let tries = 0; ; ) {
        try {
          await importAll(mine.signal, () => { tries = 0; });
          break;
        } catch (e) {
          if (mine.signal.aborted) return;
          // No internet, or a service asking to slow down. Nothing is lost: carry on from here in a while.
          console.warn("[import] waiting:", (e as Error).message?.slice(0, 120));
          await save();
          set({ waiting: "Waiting for the connection. The import carries on by itself." });
          await pauseFor(waits[Math.min(tries++, waits.length - 1)], mine.signal);
          if (mine.signal.aborted) return;
        }
      }
      set({ waiting: null });
      setJob((j) => ({ ...j, phase: "DONE" }));
      await save();
      deps.refresh();
    };
    work = before.then(async () => {
      if (mine.signal.aborted) return;
      const r = deps.alone ? await deps.alone(id, go) : await go();
      if (r === false && !mine.signal.aborted) set({ waiting: "The import is running in another window." });
    }).catch((e) => { if (!mine.signal.aborted) console.error("[import]", e); });
  }

  async function importAll(signal: AbortSignal, progress: () => void) {
    const check = () => { if (signal.aborted) throw new Stopped(); };
    let savedAt = Date.now();
    for (const [index, list] of get().job!.lists.entries()) {
      if (!list.chosen || list.done) continue;
      const target = list.liked ? null : await playlist(index, list, check);
      const present = target === null ? await deps.repo.likes() : await deps.repo.tracks(target);
      check();
      const there = new Set(present.map((t) => t.videoId));
      const near = nearby(present);
      for (let at = 0; at < list.songs.length; at += CHUNK) {
        const chunk = list.songs.slice(at, at + CHUNK).map((song, i) => ({ song, position: at + i }));
        await Promise.all(chunk.map(({ song }) => lookUp(song, near, check)));
        check();
        const found = get().job!.found;
        const add = chunk.flatMap(({ song, position }) => {
          const track = found[songKey(song)]?.track;
          return track && !there.has(track.videoId) && there.add(track.videoId) ? [{ track, position }] : [];
        });
        try {
          if (add.length) {
            if (target === null) await deps.repo.likeAll(add.map(({ track, position }) => ({ track, at: likedAt(list, position) })));
            else await deps.repo.addAll(target, add);
          }
        } catch (e) {
          add.forEach(({ track }) => there.delete(track.videoId));
          throw e;
        }
        check();
        progress();
        set({ waiting: null });
        if (Date.now() - savedAt > 4_000) {
          await save();
          savedAt = Date.now();
        }
      }
      edit(index, { done: true });
      await save();
      check();
      deps.refresh();
    }
  }

  const edit = (index: number, change: Partial<ImportList>) => setJob((j) => ({ ...j, lists: j.lists.map((l, i) => (i === index ? { ...l, ...change } : l)) }));
  // Changed in place: a library of thousands would otherwise be copied once per song.
  const note = (key: string, f: Found) => setJob((j) => { j.found[key] = f; return { ...j }; });

  async function lookUp(s: Song, near: (s: Song) => Track[], check: () => void) {
    const key = songKey(s);
    if (get().job!.found[key]) return;
    // Already in this playlist from an earlier import, perhaps made on another device?
    let match: Match = bestMatch(s, near(s));
    if (match.verdict !== "FOUND") {
      const tracks = new Map<string, Track>();
      for (const q of queries(s)) {
        for (const t of await search(q, check)) if (!tracks.has(t.videoId)) tracks.set(t.videoId, t);
        check();
        match = bestMatch(s, [...tracks.values()]);
        if (match.verdict === "FOUND") break;
      }
    }
    note(key, { verdict: match.verdict, track: match.track && { ...match.track, title: cleanTitle(match.track.title) } });
  }

  async function search(q: string, check: () => void): Promise<Track[]> {
    for (let tries = 0; ; tries++) {
      try {
        return await deps.find(q);
      } catch (e) {
        check();
        if (tries === 2) throw e;
        await new Promise((r) => setTimeout(r, Math.min(1_500, deps.waits?.[0] ?? 1_500)));
        check();
      }
    }
  }

  /** Spotify's own date, so Liked Songs keep their order. Without one, the file's order counts. */
  function likedAt(list: ImportList, i: number): string {
    const at = Date.parse(list.songs[i].addedAt);
    return new Date((Number.isNaN(at) ? get().job!.startedAt : at) - i).toISOString();
  }

  async function playlist(index: number, list: ImportList, check: () => void): Promise<number> {
    const { repo } = deps;
    let id = list.playlistId;
    if (id !== undefined && !(await repo.exists(id))) id = undefined;
    check();
    id ??= (await repo.imported(list.name, NOTE)) ?? undefined;
    check();
    id ??= await repo.create(list.name, NOTE);
    if (id !== list.playlistId) {
      edit(index, { playlistId: id });
      await save();
    }
    return id;
  }

  // ---- Fixing ----

  function keep(song: Song) {
    const f = get().job?.found[songKey(song)];
    if (f) note(songKey(song), { ...f, checked: true });
    void save();
  }

  /** Use `track` for `song`, in every playlist of the import that has it. */
  async function fix(song: Song, track: Track): Promise<boolean> {
    const j = get().job;
    if (!j) return false;
    const { repo } = deps;
    const key = songKey(song);
    const old = j.found[key]?.track ?? null;
    const videoId = (k: string) => (k === key ? track.videoId : j.found[k]?.track?.videoId);
    try {
      for (const l of j.lists) {
        const i = l.chosen ? l.songs.findIndex((s) => songKey(s) === key) : -1;
        if (i < 0) continue;
        const gone = old && !l.songs.some((s) => videoId(songKey(s)) === old.videoId) ? old.videoId : null;
        if (l.liked) {
          await repo.likeAll([{ track, at: likedAt(l, i) }]);
          if (gone) await repo.unlike(gone);
        } else if (l.playlistId !== undefined) {
          if (!(await repo.tracks(l.playlistId)).some((t) => t.videoId === track.videoId)) await repo.addAll(l.playlistId, [{ track, position: i }]);
          if (gone) await repo.remove(l.playlistId, gone);
        }
      }
      note(key, { verdict: "FOUND", track, checked: true });
      await save();
      deps.refresh();
      return true;
    } catch (e) {
      console.warn("[import] could not fix a song", e);
      deps.toast("Couldn't change the song. Check your connection.");
      return false;
    }
  }

  return { store, setUser, open, choose, chooseAll, start, pause, close, keep, fix };
}

/** The playlist's present songs by the words in their titles, so that each lookup compares only a few. */
function nearby(tracks: Track[]): (s: Song) => Track[] {
  const words = (s: string) => new Set(s.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean));
  const byWord = new Map<string, Track[]>();
  for (const t of tracks) for (const w of words(t.title)) (byWord.get(w) ?? byWord.set(w, []).get(w)!).push(t);
  return (s) => [...words(matchTitle(s.title))].map((w) => byWord.get(w)).filter((l) => l !== undefined).reduce<Track[] | null>((a, b) => (a && a.length <= b.length ? a : b), null) ?? [];
}
