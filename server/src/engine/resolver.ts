import { existsSync, readFileSync } from "node:fs";
import { rename, writeFile } from "node:fs/promises";
import { Cancelled, Extractor, Job, StreamInfo } from "./worker.js";

interface Lookup {
  background: boolean;
  started: boolean;
  cancelled: boolean;
  job?: Job<StreamInfo>;
  result: Promise<StreamInfo>;
}

// A video that is gone, private or region-blocked fails the same way in every mode.
const PERMANENT = /video unavailable|private video|has been removed|not available in your country|members-only|confirm your age/i;
const REFUSAL_MEMORY = 30 * 60_000;

/**
 * Turns a video id into a playable address, as rarely and as early as possible. Port of the Android app's StreamResolver.
 *
 * - Addresses are kept (in memory and in `file`) until shortly before YouTube expires them, about six hours.
 * - Requests for the same song share one lookup. A click on a song that is being prefetched makes that lookup urgent.
 * - `focus` stops lookups the user has skipped past.
 */
export class StreamResolver {
  private cache = new Map<string, StreamInfo>();
  private running = new Map<string, Lookup>();
  private refusals = new Map<string, { count: number; at: number }>();
  private launchedAt = Date.now();
  private saving: NodeJS.Timeout | null = null;

  constructor(private yt: Extractor, private file?: string) {
    try {
      if (file && existsSync(file)) {
        for (const [id, s] of Object.entries(JSON.parse(readFileSync(file, "utf8")) as Record<string, StreamInfo>)) if (this.fresh(s)) this.cache.set(id, s);
      }
    } catch { /* a damaged file only costs a few lookups */ }
  }

  private fresh = (s: StreamInfo) => s.expiresAt - 5 * 60_000 > Date.now();

  peek(id: string): StreamInfo | undefined {
    const s = this.cache.get(id);
    return s && this.fresh(s) ? s : undefined;
  }

  /** The user picked this song: look it up now and stop working on any other clicked song. */
  focus(id: string) {
    for (const [other, l] of this.running) if (other !== id && !l.background) this.stop(other, l);
    if (!this.peek(id)) this.lookup(id, true);
  }

  /** Look songs up in the background so that playing them later is instant. Replaces earlier prefetch wishes. */
  prefetch(ids: string[]) {
    for (const [id, l] of this.running) if (l.background && !l.started && !ids.includes(id)) this.stop(id, l);
    for (const id of ids) if (!this.peek(id)) this.lookup(id, false);
  }

  resolve(id: string, urgent = true): Promise<StreamInfo> {
    const known = this.peek(id);
    return known ? Promise.resolve(known) : this.lookup(id, urgent).result;
  }

  /**
   * YouTube refused this address. The next lookup is a normal one in a new session, which nearly always works. Only a
   * song that keeps being refused goes to yt-dlp's full method, which takes several seconds.
   */
  reject(id: string, stream: StreamInfo) {
    if (this.cache.get(id) !== stream) return; // already replaced
    this.cache.delete(id);
    const now = Date.now();
    if (now - stream.resolvedAt < 10 * 60_000) {
      const r = this.refusals.get(id);
      this.refusals.set(id, { count: !r || now - r.at > REFUSAL_MEMORY ? 1 : r.count + 1, at: now });
      // Session numbers start again with each launch, so one saved by an earlier run says nothing about this one.
      if (stream.resolvedAt > this.launchedAt) this.yt.renewSession(stream.session);
    }
    this.save();
  }

  /** After switching yt-dlp versions. */
  forgetSession() {
    this.launchedAt = Date.now();
    this.refusals.clear();
  }

  private queue: Promise<unknown> = Promise.resolve(); // prefetches run one at a time

  private lookup(id: string, urgent: boolean): Lookup {
    const known = this.running.get(id);
    if (known) {
      if (urgent && known.background) {
        known.background = false;
        known.job?.promote();
        if (!known.started) this.wake.get(known)?.();
      }
      return known;
    }
    const l = { background: !urgent, started: false, cancelled: false } as Lookup;
    l.result = this.run(id, l);
    l.result.catch(() => {});
    this.running.set(id, l);
    return l;
  }

  private wake = new WeakMap<Lookup, () => void>();
  private stopped = new WeakMap<Lookup, (e: Error) => void>();

  private run(id: string, l: Lookup): Promise<StreamInfo> {
    return new Promise<StreamInfo>((resolve, reject) => {
      this.stopped.set(l, reject);
      const go = async () => {
        if (l.started || l.cancelled) return;
        l.started = true;
        try {
          const s = await this.extract(id, l);
          if (l.cancelled) return;
          this.cache.set(id, s);
          this.save();
          this.finish(id, l);
          resolve(s);
        } catch (e) {
          this.finish(id, l);
          reject(e);
        }
      };
      this.wake.set(l, () => void go());
      if (l.background) this.queue = this.queue.then(go);
      else void go();
    });
  }

  private async extract(id: string, l: Lookup): Promise<StreamInfo> {
    const ask = (mode: "fast" | "full") => (l.job = this.yt.resolve(id, mode, l.background)).result;
    const r = this.refusals.get(id);
    const refused = !!r && r.count >= 2 && Date.now() - r.at < REFUSAL_MEMORY;
    try {
      return await ask(refused ? "full" : "fast");
    } catch (e) {
      const message = (e as Error).message;
      if (e instanceof Cancelled || l.cancelled || PERMANENT.test(message)) throw e;
      console.warn(`[yt] ${id}: ${refused ? "full" : "fast"} failed (${message.slice(0, 160)}), trying the other method`);
      return ask(refused ? "fast" : "full");
    }
  }

  private finish(id: string, l: Lookup) {
    if (this.running.get(id) === l) this.running.delete(id);
  }

  private stop(id: string, l: Lookup) {
    l.cancelled = true;
    l.job?.cancel();
    this.finish(id, l);
    this.stopped.get(l)?.(new Cancelled());
  }

  private save() {
    if (!this.file || this.saving) return;
    this.saving = setTimeout(() => {
      this.saving = null;
      const keep = [...this.cache].filter(([, s]) => this.fresh(s)).sort((a, b) => b[1].resolvedAt - a[1].resolvedAt).slice(0, 300);
      this.cache = new Map(keep);
      const tmp = `${this.file}.tmp`;
      writeFile(tmp, JSON.stringify(Object.fromEntries(keep))).then(() => rename(tmp, this.file!)).catch(() => {});
    }, 2_000);
    this.saving.unref();
  }
}
