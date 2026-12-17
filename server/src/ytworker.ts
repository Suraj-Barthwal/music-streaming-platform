import { ChildProcess, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

/** The worker could not be used (not installed, crashed, timed out). The caller falls back to the yt-dlp command. */
export class WorkerUnavailable extends Error {}

interface Pending {
  resolve: (out: string) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
}

/** Keeps one Python process running with yt-dlp already loaded, so requests skip the ~3 s program start-up. */
export class YtWorker {
  private proc: ChildProcess | null = null;
  private pending = new Map<number, Pending>();
  private seq = 0;
  private broken = false;
  private everReplied = false;

  constructor(private python: string) {}

  start(): ChildProcess | null {
    if (this.broken) return null;
    if (this.proc) return this.proc;
    const script = fileURLToPath(new URL("../tools/ytworker.py", import.meta.url));
    const p = spawn(this.python, [script], { stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
    this.proc = p;
    createInterface({ input: p.stdout! }).on("line", (line) => {
      let m: { id: number; ok: boolean; out?: string; error?: string };
      try {
        m = JSON.parse(line);
      } catch {
        return;
      }
      const w = this.pending.get(m.id);
      if (!w) return;
      this.pending.delete(m.id);
      clearTimeout(w.timer);
      if (!this.everReplied) {
        this.everReplied = true;
        console.info("[yt] worker ready: yt-dlp is running in-process");
      }
      if (m.ok) w.resolve(m.out ?? "");
      else w.reject(new Error(m.error ?? "yt-dlp failed"));
    });
    p.on("error", () => this.fail(p, true));
    p.on("exit", () => this.fail(p, !this.everReplied));
    p.stdin!.on("error", () => {});
    return p;
  }

  private fail(p: ChildProcess, permanent: boolean) {
    if (this.proc !== p) return;
    this.proc = null;
    if (permanent && !this.broken) {
      this.broken = true;
      console.warn("[yt] worker unavailable (is Python with yt-dlp installed?). Using the yt-dlp command instead.");
    }
    for (const [id, w] of this.pending) {
      clearTimeout(w.timer);
      w.reject(new WorkerUnavailable("worker stopped"));
      this.pending.delete(id);
    }
  }

  exec(args: string[], timeoutMs = 120_000): Promise<string> {
    const p = this.start();
    if (!p || !p.stdin?.writable) return Promise.reject(new WorkerUnavailable("worker not running"));
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new WorkerUnavailable("worker timed out"));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      p.stdin!.write(JSON.stringify({ id, args }) + "\n");
    });
  }
}
