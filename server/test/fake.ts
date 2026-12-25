import { Cancelled, Extractor, Job, Mode, StreamInfo } from "../src/engine/worker.js";

export const ID = (n: number) => `song${String(n).padStart(7, "0")}`;
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function until(what: () => boolean, ms = 5_000) {
  for (const t0 = Date.now(); !what(); await sleep(5)) if (Date.now() - t0 > ms) throw new Error("waited too long");
}

/** The audio of a song: every byte depends on the song and the place, so a wrong byte shows. */
export function audio(id: string, size: number): Buffer {
  const b = Buffer.alloc(size);
  const seed = Number(id.slice(4));
  for (let i = 0; i < size; i++) b[i] = (i * 31 + (i >> 8) * 7 + seed) & 255;
  return b;
}

/** Stands in for yt-dlp. Each lookup takes `ms`, and addresses belong to the present session. */
export class FakeYt implements Extractor {
  asked: { id: string; mode: Mode; background: boolean; promoted: boolean; cancelled: boolean }[] = [];
  renewed: number[] = [];
  session = 0;
  fail: (id: string, mode: Mode) => string | null = () => null;
  constructor(public ms = 5) {}

  resolve(id: string, mode: Mode, background: boolean): Job<StreamInfo> {
    const entry = { id, mode, background, promoted: false, cancelled: false };
    this.asked.push(entry);
    const result = sleep(this.ms).then(() => {
      if (entry.cancelled) throw new Cancelled();
      const bad = this.fail(id, mode);
      if (bad) throw new Error(bad);
      return { url: `https://audio.test/${id}?s=${this.session}&n=${this.asked.length}`, headers: { "User-Agent": "x", "Accept-Encoding": "gzip" }, mime: "audio/mp4", expiresAt: Date.now() + 6 * 3600_000, resolvedAt: Date.now(), session: this.session };
    });
    return { result, cancel: () => { entry.cancelled = true; }, promote: () => { entry.promoted = true; } };
  }
  renewSession(session: number) {
    this.renewed.push(session);
    if (session === this.session) this.session++;
  }
}

/** Stands in for YouTube's audio servers, with their measured habits. */
export class FakeCdn {
  requests: { id: string; from: number; to: number; status: number; session: number; at: number }[] = [];
  /** Sessions that only get the first 1 MB of each song. */
  limited = new Set<number>();
  /** Every address is refused for these songs. */
  refuse = new Set<string>();
  cutAfter = 0; // break the connection after this many bytes, once
  chunk = 64 * 1024;
  delay = 0;
  sent = 0;
  constructor(public size = 3_400_000) {}

  fetch = async (url: string, init: { headers: Record<string, string>; signal: AbortSignal }): Promise<Response> => {
    const u = new URL(url);
    const id = u.pathname.slice(1);
    const session = Number(u.searchParams.get("s"));
    const m = /^bytes=(\d+)-(\d+)$/.exec(init.headers.range ?? "");
    if (!m) throw new Error("a request without a limited range: YouTube would slow it to 30 KB/s");
    if (Object.keys(init.headers).some((k) => k.toLowerCase() === "accept-encoding")) throw new Error("compressed audio was requested");
    const from = Number(m[1]);
    const to = Math.min(Number(m[2]), this.size - 1);
    const status = this.refuse.has(id) || (this.limited.has(session) && to >= 1 << 20) ? 403 : 206;
    this.requests.push({ id, from, to: Number(m[2]), status, session, at: Date.now() });
    if (status === 403) return new Response("", { status });
    const data = audio(id, this.size).subarray(from, to + 1);
    let at = 0;
    const cut = this.cutAfter;
    this.cutAfter = 0;
    const body = new ReadableStream<Uint8Array>({
      pull: async (c) => {
        if (this.delay) await sleep(this.delay);
        if (init.signal.aborted) return c.error(new Error("aborted"));
        if (cut && at >= cut) return c.error(new Error("connection reset"));
        if (at >= data.length) return c.close();
        const part = data.subarray(at, at + this.chunk);
        at += part.length;
        this.sent += part.length;
        c.enqueue(new Uint8Array(part));
      },
    });
    return new Response(body, { status, headers: { "content-range": `bytes ${from}-${to}/${this.size}` } });
  };
  of(id: string) {
    return this.requests.filter((r) => r.id === id);
  }
}
