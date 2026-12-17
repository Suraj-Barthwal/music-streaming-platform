$ErrorActionPreference = "Stop"
$web = "C:\Users\Suraj\Downloads\harmonystream\harmonystream\web"
$utf8 = New-Object System.Text.UTF8Encoding($false)
Set-Location $web

function Apply-Edits($rel, $marker, $edits) {
  $full = Join-Path $web $rel
  $text = [System.IO.File]::ReadAllText($full, [System.Text.Encoding]::UTF8)
  if ($text.Contains($marker)) { Write-Host "$rel already patched, skipping"; return $null }
  $nl = if ($text.Contains("`r`n")) { "`r`n" } else { "`n" }
  foreach ($e in $edits) {
    if (-not $text.Contains($e.Old)) { throw "Anchor not found in ${rel}: $($e.Old)" }
    $new = $e.New.Replace("`r`n", "`n").Replace("`n", $nl)
    $i = $text.IndexOf($e.Old)
    $text = $text.Substring(0, $i) + $new + $text.Substring($i + $e.Old.Length)
  }
  return $text
}

# ---------- 1. The phone-side plugin (Java) ----------
$plugin = @'
package com.harmonystream.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLRequest;
import com.yausername.youtubedl_android.YoutubeDLResponse;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;

/** Runs yt-dlp on the phone (youtubedl-android). The web app calls it through the "Engine" plugin. */
@CapacitorPlugin(name = "Engine")
public class EnginePlugin extends Plugin {
    private static final ExecutorService POOL = Executors.newFixedThreadPool(4);
    private static final Object LOCK = new Object();
    private static boolean ready = false;

    @Override
    public void load() {
        // Unpack Python and yt-dlp in the background so the first search does not wait for it.
        POOL.execute(() -> {
            try {
                ensureInit();
            } catch (Exception ignored) {
            }
        });
    }

    private void ensureInit() throws Exception {
        synchronized (LOCK) {
            if (ready) return;
            YoutubeDL.getInstance().init(getContext().getApplicationContext());
            ready = true;
        }
    }

    private static String message(Throwable e) {
        Throwable t = e instanceof InvocationTargetException && e.getCause() != null ? e.getCause() : e;
        return t.getMessage() == null ? t.toString() : t.getMessage();
    }

    /** exec({ url, options: ["--dump-json", "--format=..."] }) -> { out } : the same thing the server's yt-dlp call did. */
    @PluginMethod
    public void exec(final PluginCall call) {
        final String url = call.getString("url");
        final JSONArray options = call.getArray("options");
        if (url == null || url.isEmpty()) {
            call.reject("url is required");
            return;
        }
        POOL.execute(() -> {
            try {
                ensureInit();
                YoutubeDLRequest request = new YoutubeDLRequest(url);
                if (options != null) {
                    for (int i = 0; i < options.length(); i++) request.addOption(options.getString(i));
                }
                YoutubeDLResponse response = YoutubeDL.getInstance().execute(request);
                JSObject ret = new JSObject();
                ret.put("out", response.getOut());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(message(e));
            }
        });
    }

    /** Updates yt-dlp itself. Looked up by name so it works with either spelling of the update channel. */
    @PluginMethod
    public void update(final PluginCall call) {
        POOL.execute(() -> {
            try {
                ensureInit();
                YoutubeDL yt = YoutubeDL.getInstance();
                for (Method m : YoutubeDL.class.getMethods()) {
                    if (!m.getName().equals("updateYoutubeDL")) continue;
                    Class<?>[] types = m.getParameterTypes();
                    Object[] args = new Object[types.length];
                    boolean usable = types.length >= 1;
                    if (usable) args[0] = getContext().getApplicationContext();
                    for (int i = 1; usable && i < types.length; i++) {
                        Object[] constants = types[i].getEnumConstants();
                        if (constants == null || constants.length == 0) {
                            usable = false;
                            break;
                        }
                        Object pick = constants[0];
                        for (Object c : constants) {
                            if (c.toString().toUpperCase().contains("STABLE")) {
                                pick = c;
                                break;
                            }
                        }
                        args[i] = pick;
                    }
                    if (!usable) continue;
                    Object result = m.invoke(yt, args);
                    JSObject ret = new JSObject();
                    ret.put("status", String.valueOf(result));
                    call.resolve(ret);
                    return;
                }
                call.reject("update is not available in this version of the library");
            } catch (Exception e) {
                call.reject(message(e));
            }
        });
    }
}
'@

# ---------- 2. The engine (TypeScript port of the server logic) ----------
$engine = @'
import { Capacitor, registerPlugin } from "@capacitor/core";

/**
 * Music engine for the standalone Android app.
 * Same jobs as server/src/routes/music.ts and server/src/yt.ts, but yt-dlp runs on the phone.
 * Only used when the app is built with VITE_ENGINE=local (npm run build:standalone).
 */

interface EnginePlugin {
  exec(o: { url: string; options: string[] }): Promise<{ out: string }>;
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
interface DirectAudio {
  url: string;
  mime: string;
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

const directCache = new TtlCache<DirectAudio>(30 * 60_000);
const directInflight = new Map<string, Promise<DirectAudio>>();
function getDirect(videoId: string): Promise<DirectAudio> {
  if (!VIDEO_ID.test(videoId)) return Promise.reject(new Error("invalid video id"));
  const hit = directCache.get(videoId);
  if (hit) return Promise.resolve(hit);
  const pending = directInflight.get(videoId);
  if (pending) return pending;
  const t0 = Date.now();
  const p = run(`https://www.youtube.com/watch?v=${videoId}`, ["--format=bestaudio[ext=m4a]/bestaudio", "--no-playlist", "--dump-json"])
    .then((out) => {
      const line = out.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("{")).pop();
      if (!line) throw new Error("yt-dlp returned no data");
      const j = JSON.parse(line) as { url?: string; ext?: string };
      const mime = j.ext === "m4a" ? "audio/mp4" : j.ext === "webm" ? "audio/webm" : "";
      if (!j.url || !mime) throw new Error("no usable direct url");
      const d = { url: j.url, mime };
      directCache.set(videoId, d);
      console.info(`[engine] ${videoId} extract ${Date.now() - t0}ms`);
      return d;
    })
    .finally(() => directInflight.delete(videoId));
  directInflight.set(videoId, p);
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

function preResolve(tracks: TrackDTO[], n: number) {
  for (const t of tracks.slice(0, n)) getDirect(t.videoId).catch(() => {}); // so a click can start playing quickly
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
  preResolve(mix, 2);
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

/** Handles the music-server requests on the phone. Returns null for paths it does not know. */
export async function localEngine(method: string, path: string, body: unknown): Promise<{ data: unknown } | null> {
  const u = new URL(path, "http://engine.local");
  const seg = u.pathname.split("/").filter(Boolean);

  if (method === "GET" && seg[0] === "search") {
    const q = (u.searchParams.get("q") ?? "").trim().slice(0, 100);
    if (!q) throw new Error("Empty search");
    const tracks = await search(q, 20);
    preResolve(tracks, 2);
    return { data: { tracks } };
  }
  if (method === "GET" && seg[0] === "radio" && seg[1]) return { data: await radio(seg[1]) };
  if (method === "POST" && seg[0] === "feed") return { data: await feed(body) };
  if (method === "GET" && seg[0] === "browse") return { data: await browse(u.searchParams.get("artist")?.trim().slice(0, 100) || undefined) };
  if (method === "POST" && seg[0] === "stream" && seg[1] && seg[2] === "ticket") {
    const d = await getDirect(seg[1]);
    return { data: { url: d.url } }; // an address the <audio> element can play directly
  }
  if (method === "POST" && seg[0] === "stream" && seg[1] && seg[2] === "warm") return { data: { warming: false } };
  return null;
}
'@

# ---------- 3. Patch existing files (api.ts, MainActivity.java, app/build.gradle) ----------
$apiEdits = @(
  @{ Old = 'import { cleanTracks } from "./lib/cleanTitle";'
     New = @'
import { cleanTracks } from "./lib/cleanTitle";
import { localEngine, USE_LOCAL_ENGINE } from "./lib/engine";
'@
  },
  @{ Old = '// Everything else (search, browse, streaming) goes to the music server.'
     New = @'
// Standalone Android build: the music engine runs on the phone itself.
  if (USE_LOCAL_ENGINE) {
    const r = await localEngine(method, path, init.body);
    if (r) return cleanTracks(r.data) as T;
  }

  // Everything else (search, browse, streaming) goes to the music server.
'@
  }
)
$mainEdits = @(
  @{ Old = 'super.onCreate(savedInstanceState);'
     New = @'
registerPlugin(EnginePlugin.class);
        super.onCreate(savedInstanceState);
'@
  }
)
$gradleEdits = @(
  @{ Old = 'versionName "1.0"'
     New = @'
versionName "1.0"
        ndk { abiFilters.addAll(['arm64-v8a', 'x86_64']) }
'@
  },
  @{ Old = 'buildTypes {'
     New = @'
packaging {
        jniLibs {
            useLegacyPackaging = true
        }
    }
    buildTypes {
'@
  },
  @{ Old = "implementation project(':capacitor-android')"
     New = @'
implementation project(':capacitor-android')
    implementation "io.github.junkfood02.youtubedl-android:library:0.18.1"
'@
  }
)

$apiPath    = "src\api.ts"
$mainPath   = "android\app\src\main\java\com\harmonystream\app\MainActivity.java"
$gradlePath = "android\app\build.gradle"

$apiNew    = Apply-Edits $apiPath    "lib/engine"          $apiEdits
$mainNew   = Apply-Edits $mainPath   "EnginePlugin"        $mainEdits
$gradleNew = Apply-Edits $gradlePath "youtubedl-android"   $gradleEdits

# ---------- 4. Write everything (backups first) ----------
foreach ($f in @($apiPath, $mainPath, $gradlePath)) {
  if (-not (Test-Path "$web\$f.bak")) { Copy-Item "$web\$f" "$web\$f.bak" }
}
if ($apiNew)    { [System.IO.File]::WriteAllText("$web\$apiPath", $apiNew, $utf8) }
if ($mainNew)   { [System.IO.File]::WriteAllText("$web\$mainPath", $mainNew, $utf8) }
if ($gradleNew) { [System.IO.File]::WriteAllText("$web\$gradlePath", $gradleNew, $utf8) }
[System.IO.File]::WriteAllText("$web\android\app\src\main\java\com\harmonystream\app\EnginePlugin.java", $plugin, $utf8)
[System.IO.File]::WriteAllText("$web\src\lib\engine.ts", $engine, $utf8)
[System.IO.File]::WriteAllText("$web\.env.standalone", "VITE_ENGINE=local`n", $utf8)

# ---------- 5. Build the standalone web app and copy it into the Android project ----------
npm.cmd pkg set "scripts.build:standalone=tsc --noEmit && vite build --mode standalone --outDir dist-android"
npm.cmd run build:standalone
if ($LASTEXITCODE -ne 0) { throw "Standalone web build failed" }
npx.cmd cap sync android
Write-Host "`nDone. Now in Android Studio: click 'Sync Now' (or File > Sync Project with Gradle Files), then Run on the emulator." -ForegroundColor Green