import { closeSync, createReadStream, existsSync, ftruncateSync, mkdirSync, openSync, readdirSync, read as fsRead, renameSync, statSync, unlinkSync, utimesSync, writeSync } from "node:fs";
import { extname, join } from "node:path";
import { Readable } from "node:stream";
import type { StreamResolver } from "./resolver.js";

const MIME: Record<string, string> = { ".m4a": "audio/mp4", ".mp4": "audio/mp4", ".webm": "audio/webm", ".opus": "audio/ogg", ".ogg": "audio/ogg", ".mp3": "audio/mpeg" };
const REFUSED = new Set([403, 404, 410]);
/**
 * How YouTube's servers behave decides these sizes (measured December 2026):
 * - A request without a limited Range is slowed to about 30 KB/s. With one it runs at full speed.
 * - In about one anonymous session in five, only the first 1 MB of a file is served, and a range past it gets a 403. So the
 *   first range stops at 1 MB, which always works and holds about a minute of music. If the next one is refused, a new
 *   address is looked up while that minute plays, and reading goes on from the same byte.
 */
export const FREE_BYTES = 1 << 20;
export const CHUNK_BYTES = 10 << 20;
const NEAR = 512 * 1024; // a reader this close behind a running fetch waits for it instead of starting another
const GRACE = 1_500; // browsers drop and reopen connections; only a longer silence means the user moved on

export type Fetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;

/** One run of consecutive ranges from YouTube, written into the song's file as it arrives. */
interface Fetch {
  start: number;
  pos: number;
  background: boolean;
  /** Stop after the first range: the head of the next song. */
  headOnly: boolean;
  abort: AbortController;
}

/** A song that is being fetched. Bytes land in `<id>.part`, and any number of readers follow along. */
class Partial {
  total = 0;
  mime = "";
  readonly path: string;
  private fd: number;
  private have: [number, number][] = []; // sorted, never touching
  private fetches = new Set<Fetch>();
  readonly readers = new Set<SongReader>();
  private waiters = new Set<() => void>();
  private opened: { resolve: () => void; reject: (e: Error) => void; background: boolean }[] = [];
  private closed = false;

  constructor(readonly id: string, private store: AudioStore) {
    this.path = join(store.dir, `${id}.part`);
    this.fd = openSync(this.path, "w+");
  }

  /** Bytes ready to read at `pos`. */
  available(pos: number): number {
    for (const [a, b] of this.have) if (pos >= a && pos < b) return b - pos;
    return 0;
  }

  get complete() {
    return this.total > 0 && this.available(0) === this.total;
  }

  private add(from: number, to: number) {
    const all = [...this.have, [from, to] as [number, number]].sort((x, y) => x[0] - y[0]);
    this.have = [];
    for (const [a, b] of all) {
      const last = this.have[this.have.length - 1];
      if (last && a <= last[1]) last[1] = Math.max(last[1], b);
      else this.have.push([a, b]);
    }
  }

  wake() {
    const w = [...this.waiters];
    this.waiters.clear();
    w.forEach((f) => f());
  }

  changed(): Promise<void> {
    return new Promise((r) => this.waiters.add(r));
  }

  /** Resolves once the size and type are known. */
  open(background: boolean): Promise<void> {
    if (this.total) return Promise.resolve();
    return new Promise((resolve, reject) => {
      this.opened.push({ resolve, reject, background });
      this.demand(0, background);
    });
  }

  /** Make sure something is fetching the bytes at `pos`. */
  demand(pos: number, background: boolean, headOnly = false): void {
    if (this.closed || this.available(pos)) return;
    for (const f of this.fetches) {
      if (f.start <= pos && pos - f.pos <= NEAR && pos >= f.pos) {
        if (!headOnly) f.headOnly = false;
        if (!background && f.background) {
          f.background = false;
          this.store.nudge(); // it may be pausing for whoever is waiting, which is now its own reader
          void this.store.resolver.resolve(this.id, true).catch(() => {}); // makes a lookup under way urgent
        }
        return;
      }
    }
    const f: Fetch = { start: pos, pos, background, headOnly, abort: new AbortController() };
    this.fetches.add(f);
    void this.run(f);
  }

  /** Fetch whatever is still missing, in the background. */
  fill() {
    if (!this.total || this.complete || this.fetches.size) return;
    const gap = this.have[0]?.[0] === 0 ? this.have[0][1] : 0;
    this.demand(gap, true);
  }

  private async run(f: Fetch) {
    try {
      let failures = 0;
      while (!f.abort.signal.aborted) {
        f.pos += this.available(f.pos); // someone else already got these bytes
        if (this.total && f.pos >= this.total) break;
        if (f.pos > f.start && f.headOnly) break;
        const before = f.pos;
        try {
          await this.range(f);
          failures = 0;
        } catch (e) {
          if (f.abort.signal.aborted) throw e;
          if (f.pos > before) failures = 0;
          if ((e as { fatal?: boolean }).fatal || ++failures > 3) throw e;
          await new Promise((r) => setTimeout(r, 250 * failures)); // the connection was cut: go on from the same byte
        }
      }
      this.fetches.delete(f);
      this.wake();
      if (this.store.isHeld(this.id) && !f.headOnly) this.fill();
      this.store.settle(this);
    } catch (e) {
      this.fetches.delete(f);
      if (!f.abort.signal.aborted) {
        console.warn(`[audio] ${this.id}: ${(e as Error).message?.slice(0, 160)}`);
        for (const r of [...this.readers]) if (r.pos >= f.start && r.pos - f.pos <= NEAR && !this.available(r.pos)) r.destroy(e as Error);
      }
      if (!this.total && !this.fetches.size) this.opened.splice(0).forEach((o) => o.reject(e as Error));
      this.wake();
      this.store.settle(this);
    }
  }

  private async range(f: Fetch) {
    const fatal = (message: string) => Object.assign(new Error(message), { fatal: true });
    for (let refusals = 0; ; ) {
      const stream = await this.store.resolver.resolve(this.id, !f.background).catch((e) => { throw Object.assign(e, { fatal: true }); });
      if (f.abort.signal.aborted) throw new Error("stopped");
      const until = f.pos < FREE_BYTES ? FREE_BYTES : f.pos + CHUNK_BYTES;
      const next = this.have.find(([a]) => a > f.pos)?.[0] ?? Infinity; // no need to fetch what is already here
      const last = Math.min(until, next, this.total || Infinity) - 1;
      const headers: Record<string, string> = { ...stream.headers, range: `bytes=${f.pos}-${last}` };
      for (const k of Object.keys(headers)) if (k.toLowerCase() === "accept-encoding") delete headers[k];
      const abort = new AbortController();
      const stop = () => abort.abort();
      f.abort.signal.addEventListener("abort", stop, { once: true });
      let timer = setTimeout(stop, 10_000);
      try {
        const res = await this.store.fetcher(stream.url, { headers, signal: abort.signal });
        if (REFUSED.has(res.status)) {
          void res.body?.cancel().catch(() => {});
          if (++refusals > 3) throw fatal(`YouTube keeps answering ${res.status}`);
          console.warn(`[audio] ${this.id}: YouTube answered ${res.status} at byte ${f.pos}, getting a new address`);
          this.store.resolver.reject(this.id, stream);
          continue;
        }
        const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(res.headers.get("content-range") ?? "");
        if (res.status !== 206 || !range || Number(range[1]) !== f.pos || !res.body) throw new Error(`unexpected answer ${res.status}`);
        const total = Number(range[3]);
        // A new address can lead to another version of the file. Its bytes would not fit the ones already here.
        if (this.total && (total !== this.total || stream.mime !== this.mime)) { this.store.discard(this); throw fatal("the song's file changed"); }
        if (!this.total) {
          this.total = total;
          this.mime = stream.mime;
          ftruncateSync(this.fd, total);
          this.opened.splice(0).forEach((o) => o.resolve());
        }
        const end = Math.min(last + 1, total);
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          clearTimeout(timer);
          if (f.abort.signal.aborted || this.closed) throw new Error("stopped");
          const n = Math.min(chunk.length, end - f.pos);
          writeSync(this.fd, chunk, 0, n, f.pos);
          this.add(f.pos, f.pos + n);
          f.pos += n;
          this.wake();
          if (f.background) await this.store.quiet(f); // give way to a song someone is waiting for
          timer = setTimeout(stop, 10_000);
        }
        if (f.pos < end) throw new Error("the connection was cut");
        return;
      } finally {
        clearTimeout(timer);
        f.abort.signal.removeEventListener("abort", stop);
      }
    }
  }

  /** Stop fetches nobody needs any more: the user skipped the song or jumped to another part. */
  trim() {
    const held = this.store.isHeld(this.id);
    const opening = this.opened.some((o) => o.background);
    for (const f of this.fetches) {
      const wanted = opening || [...this.readers].some((r) => r.pos >= f.start && r.pos - f.pos <= NEAR);
      if (!wanted && !(held && (f.background || !this.readers.size))) f.abort.abort();
    }
    this.store.settle(this);
  }

  get idle() {
    return !this.readers.size && !this.fetches.size && !this.opened.length;
  }

  read(buffer: Buffer, length: number, pos: number): Promise<number> {
    return new Promise((resolve, reject) => fsRead(this.fd, buffer, 0, length, pos, (e, n) => (e ? reject(e) : resolve(n))));
  }

  close(keepAs?: string) {
    if (this.closed) return;
    this.closed = true;
    for (const f of this.fetches) f.abort.abort();
    closeSync(this.fd);
    try {
      if (keepAs) renameSync(this.path, keepAs);
      else unlinkSync(this.path);
    } catch { /* cleaned up at the next start */ }
  }
}

/** Streams bytes [pos, end) of a song that may still be on its way. */
class SongReader extends Readable {
  private busy = false;
  constructor(private song: Partial, public pos: number, private end: number, private background: boolean, private store: AudioStore) {
    super({ highWaterMark: 256 * 1024 });
    song.readers.add(this);
  }

  _read() {
    if (!this.busy) void this.next();
  }

  private async next() {
    this.busy = true;
    try {
      while (!this.destroyed && this.pos < this.end) {
        const n = Math.min(this.song.available(this.pos), this.end - this.pos, 128 * 1024);
        if (n > 0) {
          const buffer = Buffer.allocUnsafe(n);
          const got = await this.song.read(buffer, n, this.pos);
          if (this.destroyed) return;
          this.pos += got;
          this.busy = false;
          this.push(buffer.subarray(0, got));
          return;
        }
        this.song.demand(this.pos, this.background);
        const done = this.background ? () => {} : this.store.waiting();
        await this.song.changed();
        done();
      }
      if (!this.destroyed) this.push(null);
    } catch (e) {
      this.destroy(e as Error);
    }
  }

  _destroy(error: Error | null, callback: (e?: Error | null) => void) {
    this.song.readers.delete(this);
    this.song.wake();
    setTimeout(() => this.song.trim(), GRACE).unref();
    callback(error);
  }
}

export interface OpenSong {
  size: number;
  mime: string;
  /** Bytes [start, end). */
  read(start: number, end: number): Readable;
}

/** The songs on disk: complete ones, and those still arriving. Oldest are deleted above `maxBytes`. */
export class AudioStore {
  private partials = new Map<string, Partial>();
  private held = new Set<string>();
  private waitingCount = 0;
  private quietWaiters: (() => void)[] = [];

  constructor(readonly dir: string, private maxBytes: number, readonly resolver: StreamResolver, readonly fetcher: Fetcher = fetch as unknown as Fetcher) {
    mkdirSync(dir, { recursive: true });
    for (const n of readdirSync(dir)) if (n.endsWith(".part") || n.endsWith(".ytdl")) try { unlinkSync(join(dir, n)); } catch { /* in use */ }
  }

  file(id: string): { path: string; mime: string } | undefined {
    for (const ext of Object.keys(MIME)) {
      const path = join(this.dir, id + ext);
      if (existsSync(path)) return { path, mime: MIME[ext] };
    }
    return undefined;
  }

  async open(id: string, background = false): Promise<OpenSong> {
    const f = this.file(id);
    if (f) {
      const now = new Date();
      try { utimesSync(f.path, now, now); } catch { /* only affects which song is deleted first */ }
      return { size: statSync(f.path).size, mime: f.mime, read: (start, end) => createReadStream(f.path, { start, end: end - 1 }) };
    }
    const song = this.partial(id);
    const done = background ? () => {} : this.waiting();
    try { await song.open(background); } finally { done(); }
    return { size: song.total, mime: song.mime, read: (start, end) => new SongReader(song, start, end, background, this) };
  }

  private partial(id: string): Partial {
    let p = this.partials.get(id);
    if (!p) this.partials.set(id, (p = new Partial(id, this)));
    return p;
  }

  isHeld = (id: string) => this.held.has(id);

  /** The user picked this song. Whatever was being prepared for others stops, unless something is still reading it. */
  focus(id: string) {
    this.hold([id]);
    this.resolver.focus(id);
    if (!this.file(id)) this.partial(id).demand(0, false);
  }

  /** Playback of `current` is safely buffered: finish it, and get the next songs ready. */
  prepare(current: string, next: string[]) {
    const todo = next.slice(0, 2).filter((id) => !this.file(id));
    this.hold([current, ...todo.slice(0, 1)]);
    this.partials.get(current)?.fill();
    this.resolver.prefetch(todo.filter((id) => !this.partials.get(id)?.available(0)));
    if (todo[0]) this.partial(todo[0]).demand(0, true, true);
  }

  private hold(ids: string[]) {
    this.held = new Set(ids);
    for (const [id, p] of this.partials) if (!this.held.has(id)) p.trim();
  }

  /** Counts someone waiting for sound; background fetches pause meanwhile. */
  waiting(): () => void {
    this.waitingCount++;
    let done = false;
    return () => {
      if (done) return;
      done = true;
      if (--this.waitingCount === 0) this.nudge();
    };
  }

  async quiet(f: Fetch) {
    while (this.waitingCount > 0 && f.background && !f.abort.signal.aborted) {
      await new Promise<void>((r) => {
        this.quietWaiters.push(r);
        f.abort.signal.addEventListener("abort", () => r(), { once: true });
      });
    }
  }

  nudge() {
    this.quietWaiters.splice(0).forEach((f) => f());
  }

  /** Move a finished song into place, and tidy up ones nobody uses. */
  settle(p: Partial) {
    if (this.partials.get(p.id) !== p || !p.idle) return;
    if (p.complete) {
      this.partials.delete(p.id);
      p.close(join(this.dir, p.id + (p.mime === "audio/webm" ? ".webm" : ".m4a")));
      this.evict();
      return;
    }
    // Keep a few unfinished songs, so going back to one is quick.
    const idle = [...this.partials.values()].filter((x) => x.idle && !this.held.has(x.id));
    for (const old of idle.slice(0, Math.max(0, idle.length - 8))) this.discard(old);
  }

  discard(p: Partial) {
    if (this.partials.get(p.id) === p) this.partials.delete(p.id);
    if (!p.readers.size) return p.close();
    for (const r of [...p.readers]) r.destroy(new Error("the song has to be loaded again"));
    setTimeout(() => p.close(), 200);
  }

  private evict() {
    const files = readdirSync(this.dir).filter((n) => MIME[extname(n)]).map((n) => ({ path: join(this.dir, n), st: statSync(join(this.dir, n)) })).sort((a, b) => a.st.mtimeMs - b.st.mtimeMs);
    let total = files.reduce((n, f) => n + f.st.size, 0);
    for (const f of files) {
      if (total <= this.maxBytes) break;
      try { unlinkSync(f.path); total -= f.st.size; } catch { /* being played */ }
    }
  }

  close() {
    for (const p of this.partials.values()) p.close();
    this.partials.clear();
  }
}
