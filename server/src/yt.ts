import { execFile } from "node:child_process";
import { mkdirSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { extname, join } from "node:path";
import { WorkerUnavailable, YtWorker } from "./ytworker.js";

export interface DirectAudio {
  url: string;
  headers: Record<string, string>;
  mime: string;
}

export interface TrackDTO {
  videoId: string;
  title: string;
  artist: string;
  duration: number;
  thumbnail: string;
}

export interface AudioFile {
  path: string;
  mime: string;
}

const MIME: Record<string, string> = { ".m4a": "audio/mp4", ".mp4": "audio/mp4", ".webm": "audio/webm", ".opus": "audio/ogg", ".ogg": "audio/ogg", ".mp3": "audio/mpeg" };

export interface MusicSource {
  search(query: string, limit?: number): Promise<TrackDTO[]>;
  /** Returns a local audio file for the video, downloading it on first use. */
  getAudio(videoId: string): Promise<AudioFile>;
  /** Already-cached file, if any. Never downloads. */
  peekAudio?(videoId: string): AudioFile | undefined;
  /** Upstream media URL, so audio can be relayed before a full download exists. */
  getDirect?(videoId: string): Promise<DirectAudio>;
  /** YouTube's own "more like this" Mix for a song (the first entry is usually the song itself). */
  getMix?(videoId: string, limit?: number): Promise<TrackDTO[]>;
}

export const VIDEO_ID = /^[\w-]{11}$/;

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

/** yt-dlp backed source. Arguments are passed as an array (no shell), IDs are validated. */
export class YtDlpSource implements MusicSource {
  private gate = new Semaphore(4);
  private searches = new TtlCache<TrackDTO[]>(5 * 60_000);
  private inflight = new Map<string, Promise<AudioFile>>();

  // A long-running yt-dlp process avoids the ~3 s start-up of every command. Set YTDLP_WORKER=off to disable it.
  private worker = process.env.YTDLP_WORKER === "off" ? null : new YtWorker(process.env.YTDLP_PYTHON ?? "python");

  constructor(private opts: { cookiesPath?: string; jsRuntime?: string; cacheDir: string; cacheMb: number }) {
    mkdirSync(opts.cacheDir, { recursive: true });
    this.worker?.start();
  }

  private run(args: string[]): Promise<string> {
    const full = [
      ...(this.opts.jsRuntime ? ["--js-runtimes", this.opts.jsRuntime] : []),
      ...(this.opts.cookiesPath ? ["--cookies", this.opts.cookiesPath] : []),
      "--no-warnings",
      "--quiet",
      ...args,
    ];
    return this.gate.run(async () => {
      if (this.worker) {
        try {
          return await this.worker.exec(full);
        } catch (e) {
          if (!(e instanceof WorkerUnavailable)) throw e; // a real yt-dlp error: do not retry the slow way
        }
      }
      return new Promise<string>((resolve, reject) => {
        execFile("yt-dlp", full, { maxBuffer: 32 * 1024 * 1024, timeout: 120_000 }, (err, stdout, stderr) =>
          err ? reject(new Error(stderr?.trim() || err.message)) : resolve(stdout),
        );
      });
    });
  }

  async search(query: string, limit = 20): Promise<TrackDTO[]> {
    const q = query.trim().slice(0, 100);
    const key = `${limit}:${q.toLowerCase()}`;
    const hit = this.searches.get(key);
    if (hit) return hit;
    const out = await this.run([`ytsearch${limit}:${q}`, "--dump-json", "--flat-playlist"]);
    const tracks = this.parseTracks(out);
    this.searches.set(key, tracks);
    return tracks;
  }

  private find(videoId: string): AudioFile | undefined {
    // yt-dlp writes <id>.<ext>.part while downloading and renames when complete, so a finished file has a plain audio extension.
    const f = readdirSync(this.opts.cacheDir).find((n) => n.startsWith(`${videoId}.`) && MIME[extname(n)]);
    return f ? { path: join(this.opts.cacheDir, f), mime: MIME[extname(f)] } : undefined;
  }

  private evict() {
    const files = readdirSync(this.opts.cacheDir)
      .map((n) => ({ p: join(this.opts.cacheDir, n), st: statSync(join(this.opts.cacheDir, n)) }))
      .filter((f) => f.st.isFile())
      .sort((a, b) => a.st.mtimeMs - b.st.mtimeMs);
    let total = files.reduce((n, f) => n + f.st.size, 0);
    const max = this.opts.cacheMb * 1024 * 1024;
    for (const f of files) {
      if (total <= max) break;
      try {
        unlinkSync(f.p);
        total -= f.st.size;
      } catch {
        /* file may be in use; skip */
      }
    }
  }

  private direct = new TtlCache<DirectAudio>(30 * 60_000);
  private mixes = new TtlCache<TrackDTO[]>(30 * 60_000);
  private directInflight = new Map<string, Promise<DirectAudio>>();

  private parseTracks(out: string): TrackDTO[] {
    const tracks: TrackDTO[] = [];
    for (const line of out.split("\n")) {
      if (!line.trim()) continue;
      try {
        const j = JSON.parse(line);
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

  async getMix(videoId: string, limit = 25): Promise<TrackDTO[]> {
    if (!VIDEO_ID.test(videoId)) return [];
    const hit = this.mixes.get(videoId);
    if (hit) return hit;
    const out = await this.run(["--flat-playlist", "--playlist-end", String(limit), "--dump-json", `https://www.youtube.com/watch?v=${videoId}&list=RD${videoId}`]);
    const tracks = this.parseTracks(out).filter((t) => t.videoId !== videoId);
    this.mixes.set(videoId, tracks);
    return tracks;
  }

  peekAudio(videoId: string): AudioFile | undefined {
    return VIDEO_ID.test(videoId) ? this.find(videoId) : undefined;
  }

  getDirect(videoId: string): Promise<DirectAudio> {
    if (!VIDEO_ID.test(videoId)) return Promise.reject(new Error("invalid video id"));
    const hit = this.direct.get(videoId);
    if (hit) return Promise.resolve(hit);
    const pending = this.directInflight.get(videoId);
    if (pending) return pending;
    const t0 = Date.now();
    const p = this.run(["-f", process.env.YTDLP_DIRECT_FORMAT ?? "bestaudio[ext=m4a]/bestaudio", "--no-playlist", "--dump-json", `https://www.youtube.com/watch?v=${videoId}`])
      .then((out) => {
        const j = JSON.parse(out) as { url?: string; ext?: string; http_headers?: Record<string, string> };
        const mime = j.ext === "m4a" ? "audio/mp4" : j.ext === "webm" ? "audio/webm" : "";
        if (!j.url || !mime) throw new Error("no usable direct url");
        const d = { url: j.url, headers: j.http_headers ?? {}, mime };
        this.direct.set(videoId, d);
        console.info(`[yt] ${videoId} extract ${Date.now() - t0}ms`);
        return d;
      })
      .finally(() => this.directInflight.delete(videoId));
    this.directInflight.set(videoId, p);
    return p;
  }

  getAudio(videoId: string): Promise<AudioFile> {
    if (!VIDEO_ID.test(videoId)) return Promise.reject(new Error("invalid video id"));
    const cached = this.find(videoId);
    if (cached) return Promise.resolve(cached);
    const pending = this.inflight.get(videoId);
    if (pending) return pending;
    const t0 = Date.now();
    const p = this.run(["-f", "bestaudio[ext=m4a]/bestaudio/best", "--no-playlist", "-o", join(this.opts.cacheDir, "%(id)s.%(ext)s"), `https://www.youtube.com/watch?v=${videoId}`])
      .then(() => {
        console.info(`[yt] ${videoId} full download ${Date.now() - t0}ms`);
        const file = this.find(videoId);
        if (!file) throw new Error("download finished but no audio file was found");
        this.evict();
        return file;
      })
      .finally(() => this.inflight.delete(videoId));
    this.inflight.set(videoId, p);
    return p;
  }
}
