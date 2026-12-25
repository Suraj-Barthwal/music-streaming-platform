import { create } from "zustand";
import { api, Shelf, Track } from "../api";
import { browseShelves, distinct, epochDay, isFull, seeds, topArtist } from "../lib/musicRules";

interface Shown {
  recent: Track[];
  feed: Shelf[];
  browse: Shelf[];
}
interface HomeState extends Shown {
  /** Every shelf has had its answer. */
  done: boolean;
  /** Shows what was here last time at once, then brings it up to date. */
  load: (user: string, interests: string[]) => Promise<void>;
}

const NONE: Shown = { recent: [], feed: [], browse: [] };
const FRESH_MS = 30 * 60_000;
const key = (user: string) => `hs-home:${user}`;
const saved = (user: string): Shown | null => {
  try { return JSON.parse(localStorage.getItem(key(user)) ?? "null"); } catch { return null; }
};
const list = (path: string) => api<{ tracks: Track[] }>(path).then((r) => r.tracks).catch(() => null);

let shownFor = "";
let loadedAt = 0;
let turn = 0;

export const useHome = create<HomeState>((set, get) => ({
  ...NONE,
  done: false,
  load: async (user, interests) => {
    const now = [user, ...interests].join("|");
    const same = now === shownFor;
    const mine = ++turn;
    const live = () => mine === turn;
    if (!shownFor.startsWith(`${user}|`) && shownFor !== user) set({ ...NONE, ...saved(user), done: false });
    shownFor = now;

    const history = async () => {
      const plays = await list("/library/history");
      if (live() && plays) set({ recent: distinct(plays).slice(0, 12) });
      return plays ?? [];
    };
    if (same && get().done && Date.now() - loadedAt < FRESH_MS) return void (await history());

    set({ done: false });
    // Personal shelves need the likes and plays from the account; do not hold the page up for them.
    const [likes, plays] = await Promise.race([
      Promise.all([list("/library/likes").then((l) => l ?? []), history()]),
      new Promise<[Track[], Track[]]>((r) => setTimeout(() => r([[], []]), 4_000)),
    ]);
    if (!live()) return;

    const specs = browseShelves(topArtist(plays), interests, epochDay());
    const got = new Map<string, Shelf>();
    const start = seeds(likes, distinct(plays));
    const exclude = [...new Set([...plays, ...likes].map((t) => t.videoId))].slice(0, 800);
    const feed = !start.length ? Promise.resolve([] as Shelf[]) : api<{ shelves: Shelf[] }>("/feed", { method: "POST", body: { seeds: start, exclude } }).then((r) => r.shelves).catch(() => null);
    void feed.then((f) => { if (live() && f) set({ feed: f }); });
    const old = get().browse;
    await Promise.all(specs.map(async (s) => {
      const tracks = await list(`/shelf?q=${encodeURIComponent(s.query)}`);
      if (!live() || !tracks) return;
      got.set(s.id, { id: s.id, title: s.title, tracks });
      // Rows keep their order while they arrive, and yesterday's stay in place until today's are here.
      set({ browse: specs.flatMap((x) => got.get(x.id) ?? old.find((o) => o.id === x.id) ?? []).filter(isFull) });
    }));
    await feed;
    if (!live()) return;
    loadedAt = got.size ? Date.now() : 0; // offline: try again on the next visit
    if (!got.size) set({ browse: old });
    set({ done: true });
    const { recent, feed: f, browse } = get();
    try { localStorage.setItem(key(user), JSON.stringify({ recent, feed: f, browse })); } catch { /* storage unavailable */ }
  },
}));
