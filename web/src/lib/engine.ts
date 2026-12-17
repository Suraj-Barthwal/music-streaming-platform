import { Capacitor, registerPlugin } from "@capacitor/core";

/**
 * Music engine for the standalone Android app.
 * Same jobs as server/src/routes/music.ts and server/src/yt.ts, but yt-dlp runs on the phone.
 * Only used when the app is built with VITE_ENGINE=local (npm run build:standalone).
 */

interface EnginePlugin {
  exec(o: { url: string; options: string[] }): Promise<{ out: string }>;
  /** Downloads the song into the app's storage (or reuses the copy already there) and returns the file path. */
  download(o: { videoId: string }): Promise<{ path: string }>;
  update(): Promise<{ status: string }>;
}
const Engine = registerPlugin<EnginePlugin>("Engine");

export const USE_LOCAL_ENGINE: boolean = import.meta.env.VITE_ENGINE === "local" && Capacitor.isNativePlatform();

interface TrackDTO {
  videoId: string;
  title: string;
  artist: string;
  duration: number;
  thumbnail: string;
}
interface ShelfDTO {
  id: string;
  title: string;
  tracks: TrackDTO[];
}

const VIDEO_ID = /^[\w-]{11}$/;

class Semaphore {
  private waiting: (() => void)[] = [];
  constructor(private slots: number) {}
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.slots > 0) this.slots--;
    else await new Promise<void>((r) => this.waiting.push(r));
    try {
      return await fn();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.slots++;
    }
  }
}

class TtlCache<V> {
  private m = new Map<string, { v: V; exp: number }>();
  constructor(private ttlMs: number, private max = 500) {}
  get(k: string): V | undefined {
    const e = this.m.get(k);
    if (!e) return undefined;
    if (e.exp < Date.now()) {
      this.m.delete(k);
      return undefined;
    }
    return e.v;
  }
  set(k: string, v: V) {
    if (this.m.size >= this.max) this.m.delete(this.m.keys().next().value as string);
    this.m.set(k, { v, exp: Date.now() + this.ttlMs });
  }
}

/* ---------- running yt-dlp on the phone ---------- */

const gate = new Semaphore(3);
const UPDATED_KEY = "harmonystream-ytdlp-updated";
let fresh: Promise<void> | null = null;

/** Make sure yt-dlp is recent (YouTube changes often). Checked once a day; never blocks longer than 40 s. */
function ensureFresh(): Promise<void> {
  if (fresh) return fresh;
  let last = 0;
  try {
    last = Number(localStorage.getItem(UPDATED_KEY) ?? 0);
  } catch {
    /* storage unavailable: just update */
  }
  if (Date.now() - last < 24 * 3600_000) return (fresh = Promise.resolve());
  const update = Engine.update().then((r) => {
    console.info(`[engine] yt-dlp update: ${r.status}`);
    try {
      localStorage.setItem(UPDATED_KEY, String(Date.now()));
    } catch {
      /* ignore */
    }
  });
  const timeout = new Promise<void>((res) => setTimeout(res, 40_000));
  fresh = Promise.race([update, timeout]).catch((e) => console.warn("[engine] yt-dlp update failed", e));
  return fresh;
}

function run(url: string, options: string[]): Promise<string> {
  return gate.run(async () => {
    await ensureFresh();
    const r = await Engine.exec({ url, options: ["--no-warnings", "--quiet", ...options] });
    return r.out;
  });
}

/* ---------- yt-dlp results (ported from server/src/yt.ts) ---------- */

function parseTracks(out: string): TrackDTO[] {
  const tracks: TrackDTO[] = [];
  for (const line of out.split("\n")) {
    if (!line.trim()) continue;
    try {
      const j = JSON.parse(line) as { id?: unknown; title?: unknown; channel?: unknown; uploader?: unknown; duration?: unknown };
      if (typeof j.id !== "string" || !VIDEO_ID.test(j.id)) continue;
      tracks.push({
        videoId: j.id,
        title: String(j.title ?? "Unknown title"),
        artist: String(j.channel ?? j.uploader ?? "Unknown artist").replace(/ - Topic$/, ""),
        duration: Math.round(Number(j.duration) || 0),
        thumbnail: `https://i.ytimg.com/vi/${j.id}/mqdefault.jpg`,
      });
    } catch {
      /* skip malformed line */
    }
  }
  return tracks;
}

const searches = new TtlCache<TrackDTO[]>(5 * 60_000);
async function search(query: string, limit = 20): Promise<TrackDTO[]> {
  const q = query.trim().slice(0, 100);
  const key = `${limit}:${q.toLowerCase()}`;
  const hit = searches.get(key);
  if (hit) return hit;
  const out = await run(`ytsearch${limit}:${q}`, ["--dump-json", "--flat-playlist"]);
  const tracks = parseTracks(out);
  searches.set(key, tracks);
  return tracks;
}

const mixes = new TtlCache<TrackDTO[]>(30 * 60_000);
async function getMix(videoId: string, limit = 25): Promise<TrackDTO[]> {
  if (!VIDEO_ID.test(videoId)) return [];
  const hit = mixes.get(videoId);
  if (hit) return hit;
  const out = await run(`https://www.youtube.com/watch?v=${videoId}&list=RD${videoId}`, ["--flat-playlist", `--playlist-end=${limit}`, "--dump-json"]);
  const tracks = parseTracks(out).filter((t) => t.videoId !== videoId);
  mixes.set(videoId, tracks);
  return tracks;
}

// Songs are downloaded by yt-dlp into the app's storage and played from there. The Android web view cannot
// play YouTube's own audio address directly (it needs headers that only yt-dlp sends).
const dlGate = new Semaphore(2);
const audioInflight = new Map<string, Promise<string>>();
function getAudioUrl(videoId: string): Promise<string> {
  if (!VIDEO_ID.test(videoId)) return Promise.reject(new Error("invalid video id"));
  const pending = audioInflight.get(videoId);
  if (pending) return pending;
  const t0 = Date.now();
  const p = dlGate
    .run(async () => {
      await ensureFresh();
      const r = await Engine.download({ videoId });
      return Capacitor.convertFileSrc(r.path);
    })
    .then((url) => {
      console.info(`[engine] ${videoId} ready after ${Date.now() - t0}ms`);
      return url;
    })
    .finally(() => audioInflight.delete(videoId));
  audioInflight.set(videoId, p);
  return p;
}

/* ---------- routes (ported from server/src/routes/music.ts) ---------- */

const SHELVES = [
  { id: "hits", title: "Today's top hits", query: "top new songs this week official audio" },
  { id: "chill", title: "Chill vibes", query: "chill acoustic songs official audio" },
  { id: "workout", title: "Workout energy", query: "workout motivation songs official audio" },
  { id: "throwback", title: "Throwback hits", query: "2000s throwback hits official audio" },
  { id: "party", title: "Party starters", query: "party dance songs official audio" },
];

// Search results are full of hour-long mixes and playlists; keep only single songs.
const MIX = /\b(playlist|mix|hours?|hrs?|compilation|jukebox|non[- ]?stop|full album|top \d+)\b/i;
const isSong = (t: TrackDTO) => t.duration >= 90 && t.duration <= 480 && !MIX.test(t.title);

async function songs(query: string): Promise<TrackDTO[]> {
  const seen = new Set<string>();
  return (await search(query, 30)).filter(isSong).filter((t) => !seen.has(t.videoId) && seen.add(t.videoId)).slice(0, 12);
}

async function radio(videoId: string) {
  if (!VIDEO_ID.test(videoId)) throw new Error("Invalid video id");
  const mix = await getMix(videoId, 30).catch(() => [] as TrackDTO[]);
  const seen = new Set<string>([videoId]);
  const per = new Map<string, number>();
  const tracks = mix
    .filter(isSong)
    .filter((t) => {
      const c = per.get(t.artist) ?? 0;
      if (seen.has(t.videoId) || c >= 5) return false;
      seen.add(t.videoId);
      per.set(t.artist, c + 1);
      return true;
    })
    .slice(0, 25);
  return { tracks };
}

interface Seed {
  id: string;
  title: string;
  why: "liked" | "played";
}

async function feed(body: unknown) {
  const b = (body ?? {}) as { seeds?: Seed[]; exclude?: string[] };
  const seeds = (b.seeds ?? []).filter((s) => VIDEO_ID.test(s.id)).slice(0, 6);
  if (!seeds.length) return { shelves: [] as ShelfDTO[], tracks: [] as TrackDTO[] };

  // Do not suggest what you have just heard or already liked.
  const seen = new Set<string>([...seeds.map((s) => s.id), ...(b.exclude ?? [])]);

  const lists = await Promise.all(seeds.map((s) => getMix(s.id, 25).catch(() => [] as TrackDTO[])));
  const used = new Set<string>();
  const take = (tracks: TrackDTO[], n: number, perArtist: number) => {
    const out: TrackDTO[] = [];
    const per = new Map<string, number>();
    for (const t of tracks) {
      if (out.length >= n) break;
      const c = per.get(t.artist) ?? 0;
      if (!isSong(t) || seen.has(t.videoId) || used.has(t.videoId) || c >= perArtist) continue;
      per.set(t.artist, c + 1);
      used.add(t.videoId);
      out.push(t);
    }
    return out;
  };
  const clean = (s: string) => (s.replace(/[(\[][^)\]]*[)\]]/g, "").replace(/\s+/g, " ").trim() || s).slice(0, 48);

  const interleaved: TrackDTO[] = [];
  for (let i = 0; i < 25; i++) for (const l of lists) if (l[i]) interleaved.push(l[i]);
  const mix = take(interleaved, 20, 3);
  const shelves: ShelfDTO[] = [];
  if (mix.length >= 3) shelves.push({ id: "feed-mix", title: "Made for you", tracks: mix });
  seeds.forEach((s, i) => {
    const tracks = take(lists[i], 12, 4);
    if (tracks.length >= 3) shelves.push({ id: `feed-${s.id}`, title: `Because you ${s.why} ${clean(s.title)}`, tracks });
  });
  return { shelves, tracks: mix };
}

const shelfCache = new Map<string, { exp: number; tracks: TrackDTO[] }>();
async function browse(artist?: string) {
  const forYou = async (): Promise<ShelfDTO | null> => {
    if (!artist) return null;
    try {
      return { id: "for-you", title: `More from ${artist}`, tracks: await songs(`${artist} best songs`) };
    } catch {
      return null;
    }
  };
  const generic = SHELVES.map(async (s): Promise<ShelfDTO> => {
    const hit = shelfCache.get(s.id);
    if (hit && hit.exp > Date.now()) return { id: s.id, title: s.title, tracks: hit.tracks };
    try {
      const tracks = await songs(s.query);
      shelfCache.set(s.id, { exp: Date.now() + 3600_000, tracks });
      return { id: s.id, title: s.title, tracks };
    } catch {
      return { id: s.id, title: s.title, tracks: hit?.tracks ?? [] };
    }
  });
  const shelves = await Promise.all([forYou(), ...generic]);
  return { shelves: shelves.filter((s): s is ShelfDTO => !!s && s.tracks.length >= 3) };
}

const warming = new Set<string>();

/** Handles the music-server requests on the phone. Returns null for paths it does not know. */
export async function localEngine(method: string, path: string, body: unknown): Promise<{ data: unknown } | null> {
  const u = new URL(path, "http://engine.local");
  const seg = u.pathname.split("/").filter(Boolean);

  if (method === "GET" && seg[0] === "search") {
    const q = (u.searchParams.get("q") ?? "").trim().slice(0, 100);
    if (!q) throw new Error("Empty search");
    const tracks = await search(q, 20);
    return { data: { tracks } };
  }
  if (method === "GET" && seg[0] === "radio" && seg[1]) return { data: await radio(seg[1]) };
  if (method === "POST" && seg[0] === "feed") return { data: await feed(body) };
  if (method === "GET" && seg[0] === "browse") return { data: await browse(u.searchParams.get("artist")?.trim().slice(0, 100) || undefined) };
  if (method === "POST" && seg[0] === "stream" && seg[1] && seg[2] === "ticket") {
    return { data: { url: await getAudioUrl(seg[1]) } }; // a local address the <audio> element can play
  }
  // Prefetch: the player asks for the next song while the current one plays. One at a time.
  if (method === "POST" && seg[0] === "stream" && seg[1] && seg[2] === "warm") {
    const id = seg[1];
    if (!VIDEO_ID.test(id) || warming.has(id) || warming.size >= 1) return { data: { warming: false } };
    warming.add(id);
    getAudioUrl(id)
      .catch(() => {})
      .finally(() => warming.delete(id));
    return { data: { warming: true } };
  }
  return null;
}
