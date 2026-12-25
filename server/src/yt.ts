import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { AudioStore, OpenSong } from "./engine/audio.js";
import { StreamResolver } from "./engine/resolver.js";
import { UpdateState, YtDlpUpdater } from "./engine/updater.js";
import { Pool, TrackDTO, YtWorker } from "./engine/worker.js";

export type { TrackDTO } from "./engine/worker.js";
export type { OpenSong } from "./engine/audio.js";

export interface EngineStatus {
  version: string | null;
  auto: boolean;
  update: UpdateState;
}

export interface MusicSource {
  search(query: string, limit?: number, pool?: Pool): Promise<TrackDTO[]>;
  /** YouTube's own "more like this" Mix for a song. */
  getMix(videoId: string, limit?: number): Promise<TrackDTO[]>;
  /** The user picked this song: get it now, and drop work for songs they skipped. */
  focus(videoId: string): void;
  /** A song's audio, from disk or straight from YouTube. */
  open(videoId: string, background?: boolean): Promise<OpenSong>;
  /** The current song is safely buffered: finish it and get the next ones ready. */
  prepare(current: string, next: string[]): void;
  /** Look addresses up ahead of a likely click. */
  prefetch(videoIds: string[]): void;
  status(): EngineStatus;
  setAutoUpdate(on: boolean): void;
  update(): Promise<void>;
}

export const VIDEO_ID = /^[\w-]{11}$/;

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

export interface SourceOptions {
  python: string;
  node?: string;
  cookies?: string;
  cacheDir: string;
  cacheMb: number;
}

/** Everything that comes from YouTube: a warm yt-dlp, remembered addresses, and songs on disk. */
export class YtDlpSource implements MusicSource {
  private yt: YtWorker;
  private resolver: StreamResolver;
  private audio: AudioStore;
  private updater: YtDlpUpdater;
  private searches = new TtlCache<TrackDTO[]>(5 * 60_000);
  private mixes = new TtlCache<TrackDTO[]>(30 * 60_000);
  private timer: NodeJS.Timeout;

  constructor(opts: SourceOptions) {
    const home = dirname(opts.cacheDir);
    mkdirSync(home, { recursive: true });
    this.yt = new YtWorker(opts);
    this.resolver = new StreamResolver(this.yt, join(home, "streams.json"));
    this.audio = new AudioStore(opts.cacheDir, opts.cacheMb * 1024 * 1024, this.resolver);
    this.updater = new YtDlpUpdater(join(home, "ytdlp"), this.yt);
    this.updater.start(process.env.YTDLP_BUILT_IN || null).catch((e) => console.error(`[yt] the music engine could not start: ${(e as Error).message}`));
    const check = () => { if (this.updater.due()) void this.update(); };
    this.timer = setInterval(check, 3600_000);
    this.timer.unref();
    setTimeout(check, 60_000).unref(); // not while the first songs of the session are being picked
  }

  async search(query: string, limit = 20, pool: Pool = "urgent"): Promise<TrackDTO[]> {
    const q = query.trim().slice(0, 100);
    const key = `${limit}:${q.toLowerCase()}`;
    const hit = this.searches.get(key);
    if (hit) return hit;
    const tracks = await this.yt.search(q, limit, pool).result;
    this.searches.set(key, tracks);
    return tracks;
  }

  async getMix(videoId: string, limit = 30): Promise<TrackDTO[]> {
    const hit = this.mixes.get(videoId);
    if (hit) return hit;
    const tracks = (await this.yt.mix(videoId, limit).result).filter((t) => t.videoId !== videoId);
    this.mixes.set(videoId, tracks);
    return tracks;
  }

  focus = (videoId: string) => this.audio.focus(videoId);
  open = (videoId: string, background = false) => this.audio.open(videoId, background);
  prepare = (current: string, next: string[]) => this.audio.prepare(current, next);
  prefetch = (videoIds: string[]) => this.resolver.prefetch(videoIds.filter((id) => !this.audio.file(id)));
  status = () => ({ version: this.yt.version, auto: this.updater.auto, update: this.updater.state });
  setAutoUpdate = (on: boolean) => { this.updater.auto = on; };

  async update() {
    const before = this.yt.version;
    await this.updater.update();
    if (this.yt.version !== before) this.resolver.forgetSession();
  }

  close() {
    clearInterval(this.timer);
    this.audio.close();
    this.yt.close();
  }
}
