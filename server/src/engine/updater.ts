import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { unzipSync } from "fflate";
import type { Extractor } from "./worker.js";

export interface UpdateState {
  phase: "idle" | "checking" | "downloading" | "done" | "failed";
  message: string;
}

/** The part of YtWorker the updater uses. */
export interface Updatable {
  version: string | null;
  start(folder?: string): Promise<string>;
  switchTo(folder: string, check: (trial: Extractor) => Promise<void>): Promise<string>;
}

interface Release {
  version: string;
  url: string;
  sha256: string;
  requires: string[];
}

export function newer(a: string, b: string): boolean {
  const x = a.split(".").map((n) => parseInt(n, 10) || 0);
  const y = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

const DAY = 24 * 3600_000;
const VERSION = /^\d+(\.\d+)+$/;

/**
 * Keeps yt-dlp current without an app update. YouTube changes often, and yt-dlp releases follow it.
 *
 * yt-dlp is pure Python, so an update is just the official wheel from PyPI: check its SHA-256, unpack it next to the old
 * one, start it beside the running one, and change over only if it finds a real song. The built-in copy always remains.
 */
export class YtDlpUpdater {
  state: UpdateState = { phase: "idle", message: "" };
  private saved: { active?: string; checked?: number; auto?: boolean } = {};
  private running: Promise<void> | null = null;

  constructor(private root: string, private yt: Updatable, private get: (url: string) => Promise<Response> = fetch) {
    try { this.saved = JSON.parse(readFileSync(join(root, "state.json"), "utf8")); } catch { /* first start */ }
  }

  get auto() {
    return this.saved.auto !== false;
  }
  set auto(on: boolean) {
    this.save({ auto: on });
  }

  private save(change: typeof this.saved) {
    this.saved = { ...this.saved, ...change };
    mkdirSync(this.root, { recursive: true });
    const tmp = join(this.root, "state.tmp");
    writeFileSync(tmp, JSON.stringify(this.saved));
    renameSync(tmp, join(this.root, "state.json"));
  }

  private folder(version: string) {
    return join(this.root, version);
  }

  /** Start with the installed update, or go back to the built-in version if it does not load or is older. */
  async start(builtIn: string | null) {
    const v = this.saved.active;
    if (v && VERSION.test(v) && existsSync(join(this.folder(v), "yt_dlp", "version.py")) && (!builtIn || newer(v, builtIn))) {
      try {
        await this.yt.start(this.folder(v));
        return;
      } catch (e) {
        console.warn(`[yt] yt-dlp ${v} did not start (${(e as Error).message}), going back to the built-in version`);
      }
    }
    if (v) {
      this.save({ active: undefined });
      if (VERSION.test(v)) rmSync(this.folder(v), { recursive: true, force: true });
    }
    await this.yt.start();
  }

  due() {
    return this.auto && Date.now() - (this.saved.checked ?? 0) > DAY;
  }

  update(): Promise<void> {
    return (this.running ??= this.run().finally(() => (this.running = null)));
  }

  private async run() {
    this.state = { phase: "checking", message: "Checking for updates" };
    try {
      const latest = await this.release("yt-dlp");
      const have = this.yt.version;
      if (have && !newer(latest.version, have)) {
        this.save({ checked: Date.now() });
        this.state = { phase: "done", message: `yt-dlp ${have} is up to date` };
        return;
      }
      this.state = { phase: "downloading", message: `Downloading yt-dlp ${latest.version}` };
      const dir = this.folder(latest.version);
      rmSync(dir, { recursive: true, force: true });
      try {
        this.unpack(await this.download(latest), dir);
        // The challenge-solver scripts must be the exact version this yt-dlp release was built for.
        const ejs = latest.requires.map((r) => /^yt-dlp-ejs==([\d.]+)/.exec(r)?.[1]).find(Boolean);
        if (ejs) this.unpack(await this.download(await this.release("yt-dlp-ejs", ejs)), dir);
        await this.yt.switchTo(dir, async (trial) => void (await trial.resolve("jNQXAC9IVRw", "fast", false).result));
      } catch (e) {
        rmSync(dir, { recursive: true, force: true });
        throw e;
      }
      this.save({ active: latest.version, checked: Date.now() });
      this.state = { phase: "done", message: `Updated to yt-dlp ${latest.version}` };
      for (const n of readdirSync(this.root, { withFileTypes: true })) {
        // The previous version may still be finishing a request; what cannot be deleted now goes next time.
        if (n.isDirectory() && n.name !== latest.version) try { rmSync(join(this.root, n.name), { recursive: true, force: true }); } catch { /* in use */ }
      }
    } catch (e) {
      console.warn("[yt] yt-dlp update failed:", (e as Error).message);
      this.state = { phase: "failed", message: "Couldn't update yt-dlp. The current version stays in use." };
    }
  }

  private async fetchBytes(url: string): Promise<Uint8Array> {
    const res = await this.get(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }

  private async release(name: string, version?: string): Promise<Release> {
    const j = JSON.parse(new TextDecoder().decode(await this.fetchBytes(`https://pypi.org/pypi/${name}/${version ? `${version}/` : ""}json`)));
    const wheel = (j.urls as { packagetype: string; url: string; digests: { sha256: string } }[]).find((u) => u.packagetype === "bdist_wheel");
    if (!wheel || !VERSION.test(j.info.version) || !wheel.url.startsWith("https://")) throw new Error(`no usable release of ${name}`);
    return { version: j.info.version, url: wheel.url, sha256: wheel.digests.sha256, requires: j.info.requires_dist ?? [] };
  }

  private async download(r: Release): Promise<Uint8Array> {
    const bytes = await this.fetchBytes(r.url);
    if (createHash("sha256").update(bytes).digest("hex") !== r.sha256) throw new Error("checksum mismatch");
    return bytes;
  }

  private unpack(wheel: Uint8Array, dir: string) {
    const base = resolve(dir) + sep;
    const files = unzipSync(wheel, { filter: (f) => !f.name.endsWith("/") && /^yt_dlp(_ejs)?\//.test(f.name) });
    for (const [name, data] of Object.entries(files)) {
      const to = resolve(dir, name);
      if (!to.startsWith(base)) throw new Error("bad path in wheel");
      mkdirSync(dirname(to), { recursive: true });
      writeFileSync(to, data);
    }
  }
}
