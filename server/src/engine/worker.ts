import { ChildProcess, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

export interface TrackDTO {
  videoId: string;
  title: string;
  artist: string;
  duration: number;
  thumbnail: string;
}

/** Direct, short-lived address of a song's audio. `session` is the anonymous YouTube session it belongs to. */
export interface StreamInfo {
  url: string;
  headers: Record<string, string>;
  mime: string;
  expiresAt: number;
  resolvedAt: number;
  session: number;
}

export class Cancelled extends Error {
  constructor() {
    super("cancelled");
  }
}

/** A request under way: it can be stopped, or made urgent. */
export interface Job<T> {
  result: Promise<T>;
  cancel(): void;
  promote(): void;
}

export type Pool = "urgent" | "prefetch" | "catalog" | "import";
export type Mode = "fast" | "full";

/** What the rest of the engine needs from yt-dlp. Tests use a stand-in. */
export interface Extractor {
  resolve(videoId: string, mode: Mode, background: boolean): Job<StreamInfo>;
  renewSession(session: number): void;
}

interface Reply {
  id?: number;
  ready?: boolean;
  version?: string;
  ok?: boolean;
  error?: string;
  cancelled?: boolean;
  url?: string;
  headers?: Record<string, string>;
  mime?: string;
  expire?: number;
  session?: number;
  ms?: number;
  tracks?: TrackDTO[];
}
interface Pending {
  resolve: (r: Reply) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
}

/** One running Python process with yt-dlp loaded. */
class Process {
  readonly ready: Promise<string>;
  private proc: ChildProcess;
  private pending = new Map<number, Pending>();
  private seq = 0;
  dead = false;
  onExit: () => void = () => {};

  constructor(python: string, args: string[]) {
    const script = fileURLToPath(new URL("../../tools/ytworker.py", import.meta.url));
    this.proc = spawn(python, [script, ...args], { stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
    this.ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => { reject(new Error("yt-dlp took too long to start")); this.stop(); }, 60_000);
      this.proc.on("error", (e) => { clearTimeout(timer); reject(e); this.end(); });
      this.proc.on("exit", (code) => { clearTimeout(timer); reject(new Error(`yt-dlp stopped (${code})`)); this.end(); });
      createInterface({ input: this.proc.stdout! }).on("line", (line) => {
        let m: Reply;
        try { m = JSON.parse(line); } catch { return; }
        if (m.ready !== undefined) {
          clearTimeout(timer);
          if (m.ready) resolve(m.version ?? "");
          else reject(new Error(m.error ?? "yt-dlp did not load"));
          return;
        }
        const w = this.pending.get(m.id!);
        if (!w) return;
        this.pending.delete(m.id!);
        clearTimeout(w.timer);
        if (m.ok) w.resolve(m);
        else w.reject(m.cancelled ? new Cancelled() : new Error(m.error ?? "yt-dlp failed"));
      });
    });
    this.ready.catch(() => {});
    this.proc.stdin!.on("error", () => {});
  }

  private end() {
    if (this.dead) return;
    this.dead = true;
    for (const w of this.pending.values()) {
      clearTimeout(w.timer);
      w.reject(new Error("yt-dlp stopped"));
    }
    this.pending.clear();
    this.onExit();
  }

  tell(message: object) {
    if (!this.dead) this.proc.stdin!.write(JSON.stringify(message) + "\n");
  }

  ask(message: object, timeoutMs = 90_000): { id: number; reply: Promise<Reply> } {
    const id = ++this.seq;
    const reply = new Promise<Reply>((resolve, reject) => {
      if (this.dead) return reject(new Error("yt-dlp stopped"));
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.tell({ op: "cancel", target: id });
        reject(new Error("yt-dlp took too long"));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.tell({ id, ...message });
    });
    return { id, reply };
  }

  /** Let requests that are under way finish, then stop. */
  async retire() {
    for (let i = 0; i < 60 && this.pending.size && !this.dead; i++) await new Promise((r) => setTimeout(r, 500));
    this.stop();
  }

  stop() {
    this.proc.stdin?.end(); // the worker leaves when its input closes
    const timer = setTimeout(() => this.proc.kill(), 1_500);
    timer.unref();
    this.proc.on("exit", () => clearTimeout(timer));
  }
}

export interface WorkerOptions {
  python: string;
  /** Program that can run JavaScript for the slow fallback. In the desktop app this is Electron itself. */
  node?: string;
  cookies?: string;
}

/** yt-dlp, started once and kept warm. Restarts by itself, and can switch to another yt-dlp version while running. */
export class YtWorker implements Extractor {
  version: string | null = null;
  private current: Process | null = null;
  private folder = "";
  private closed = false;
  private failures = 0;

  constructor(private opts: WorkerOptions) {}

  private launch(folder: string) {
    const o = this.opts;
    return new Process(this.opts.python, [...(folder ? ["--ytdlp", folder] : []), ...(o.node ? ["--node", o.node] : []), ...(o.cookies ? ["--cookies", o.cookies] : [])]);
  }

  /** Starts yt-dlp from `folder`, or the built-in one for "". */
  async start(folder = ""): Promise<string> {
    this.folder = folder;
    return this.use(this.launch(folder));
  }

  private async use(p: Process): Promise<string> {
    this.current = p;
    p.onExit = () => {
      if (this.current !== p || this.closed) return;
      const wait = Math.min(30_000, 500 * 2 ** this.failures++);
      console.warn(`[yt] worker stopped, starting it again in ${wait} ms`);
      setTimeout(() => { if (!this.closed && this.current === p) void this.use(this.launch(this.folder)).catch(() => {}); }, wait);
    };
    const version = await p.ready;
    this.failures = 0;
    this.version = version;
    console.info(`[yt] yt-dlp ${version} ready`);
    return version;
  }

  /** Try another yt-dlp folder beside the running one, and change over only if `check` succeeds with it. */
  async switchTo(folder: string, check: (trial: Extractor) => Promise<void>): Promise<string> {
    const trial = this.launch(folder);
    try {
      const version = await trial.ready;
      await check({ resolve: (v, m, b) => this.resolveWith(trial, v, m, b), renewSession: (session) => void trial.ask({ op: "renew", session }).reply.catch(() => {}) });
      const old = this.current;
      this.folder = folder;
      await this.use(trial);
      void old?.retire();
      return version;
    } catch (e) {
      trial.stop();
      throw e;
    }
  }

  private async live(): Promise<Process> {
    for (let i = 0; i < 100; i++) {
      const p = this.current;
      if (p && !p.dead) { await p.ready; return p; }
      if (this.closed) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("The music engine isn't running");
  }

  private job<T>(p: Process | null, message: object, map: (r: Reply) => T): Job<T> {
    let id: number | undefined;
    let proc: Process | null = null;
    let cancelled = false;
    let promoted = false;
    const result = (async () => {
      proc = p ?? (await this.live());
      if (cancelled) throw new Cancelled();
      const ask = proc.ask(promoted ? { ...message, background: false, pool: "urgent" } : message);
      id = ask.id;
      return map(await ask.reply);
    })();
    return {
      result,
      cancel: () => { cancelled = true; if (id !== undefined) proc?.tell({ op: "cancel", target: id }); },
      promote: () => { promoted = true; if (id !== undefined) proc?.tell({ op: "promote", target: id }); },
    };
  }

  private resolveWith(p: Process | null, videoId: string, mode: Mode, background: boolean): Job<StreamInfo> {
    return this.job(p, { op: "resolve", video: videoId, mode, background, pool: background ? "prefetch" : "urgent" }, (r) => {
      console.info(`[yt] ${videoId} address found in ${r.ms} ms (${mode}${background ? ", prefetch" : ""})`);
      return { url: r.url!, headers: r.headers ?? {}, mime: r.mime ?? "audio/mp4", expiresAt: (r.expire ?? 0) * 1000, resolvedAt: Date.now(), session: r.session ?? -1 };
    });
  }

  resolve(videoId: string, mode: Mode, background: boolean): Job<StreamInfo> {
    return this.resolveWith(null, videoId, mode, background);
  }

  /** YouTube refuses this session's addresses: carry on as a new anonymous visitor. */
  renewSession(session: number) {
    const p = this.current;
    if (p && !p.dead) void p.ask({ op: "renew", session }).reply.catch(() => {});
  }

  search(query: string, limit: number, pool: Pool): Job<TrackDTO[]> {
    return this.job(null, { op: "search", query, limit, pool, background: pool !== "urgent" }, (r) => r.tracks ?? []);
  }

  mix(videoId: string, limit: number): Job<TrackDTO[]> {
    return this.job(null, { op: "mix", video: videoId, limit, pool: "catalog", background: true }, (r) => r.tracks ?? []);
  }

  close() {
    this.closed = true;
    this.current?.stop();
  }
}
