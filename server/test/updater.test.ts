import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { newer, Updatable, YtDlpUpdater } from "../src/engine/updater.js";
import { FakeYt } from "./fake.js";

const wheel = zipSync({ "yt_dlp/version.py": strToU8("v"), "yt_dlp-1.dist-info/METADATA": strToU8("m"), "other/x.py": strToU8("no") });
const evil = zipSync({ "yt_dlp/../../../evil.py": strToU8("no") });

function pypi(version: string, file: Uint8Array = wheel, sha?: string) {
  const good = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
  return async (url: string) => {
    if (url.endsWith(".whl")) return new Response(new Uint8Array(url.includes("ejs") ? zipSync({ "yt_dlp_ejs/a.js": strToU8("j") }) : file));
    const ejs = url.includes("ejs");
    if (ejs && !url.includes("/0.9.0/")) return new Response("", { status: 404 });
    return Response.json({ info: { version: ejs ? "0.9.0" : version, requires_dist: ejs ? null : ["yt-dlp-ejs==0.9.0; extra == \"default\""] }, urls: [{ packagetype: "sdist", url: "https://x/a.tar.gz", digests: { sha256: "0" } }, { packagetype: "bdist_wheel", url: `https://x/${ejs ? "ejs" : "yt"}.whl`, digests: { sha256: ejs ? good(zipSync({ "yt_dlp_ejs/a.js": strToU8("j") })) : sha ?? good(file) } }] });
  };
}
class Engine implements Updatable {
  version: string | null = "2026.12.12";
  started: string[] = [];
  broken = false;
  constructor(private findsSongs = true) {}
  async start(folder = "") {
    this.started.push(folder);
    if (folder && this.broken) throw new Error("does not load");
    return (this.version = folder ? "new" : "2026.12.12");
  }
  async switchTo(folder: string, check: (t: FakeYt) => Promise<void>) {
    const yt = new FakeYt();
    if (!this.findsSongs) yt.fail = () => "no songs";
    await check(yt);
    this.started.push(folder);
    return (this.version = folder.split(/[\\/]/).pop()!);
  }
}
const home = () => mkdtempSync(join(tmpdir(), "hs-up-"));

describe("yt-dlp updates", () => {
  it("compares versions as numbers", () => {
    expect(newer("2027.1.3", "2026.12.12")).toBe(true);
    expect(newer("2026.12.12.1", "2026.12.12")).toBe(true);
    expect(newer("2026.12.12", "2026.12.12")).toBe(false);
    expect(newer("2026.9.30", "2026.12.12")).toBe(false);
  });

  it("installs a verified update and starts with it next time", async () => {
    const dir = home();
    const e = new Engine();
    const u = new YtDlpUpdater(dir, e, pypi("2027.1.1") as typeof fetch);
    expect(u.due()).toBe(true);
    await u.update();
    expect(u.state).toEqual({ phase: "done", message: "Updated to yt-dlp 2027.1.1" });
    expect(existsSync(join(dir, "2027.1.1", "yt_dlp", "version.py")) && existsSync(join(dir, "2027.1.1", "yt_dlp_ejs", "a.js"))).toBe(true);
    expect(existsSync(join(dir, "2027.1.1", "other"))).toBe(false);
    expect(u.due()).toBe(false);
    const next = new Engine();
    await new YtDlpUpdater(dir, next).start("2026.12.12");
    expect(next.started).toEqual([join(dir, "2027.1.1")]);
  });

  it("refuses a download whose checksum is wrong, or that writes outside its folder", async () => {
    for (const get of [pypi("2027.1.1", wheel, "0".repeat(64)), pypi("2027.1.1", evil)]) {
      const dir = home();
      const e = new Engine();
      const u = new YtDlpUpdater(dir, e, get as typeof fetch);
      await u.update();
      expect(u.state.phase).toBe("failed");
      expect(e.started).toEqual([]);
      expect(e.version).toBe("2026.12.12");
      expect(existsSync(join(dir, "2027.1.1"))).toBe(false);
      expect(existsSync(join(dir, "..", "evil.py"))).toBe(false);
    }
  });

  it("keeps the old version when the new one cannot find songs", async () => {
    const dir = home();
    const e = new Engine(false);
    const u = new YtDlpUpdater(dir, e, pypi("2027.1.1") as typeof fetch);
    await u.update();
    expect([u.state.phase, e.version, existsSync(join(dir, "2027.1.1"))]).toEqual(["failed", "2026.12.12", false]);
  });

  it("goes back to the built-in version if the update no longer loads, or the app brings a newer one", async () => {
    for (const [broken, builtIn] of [[true, "2026.12.12"], [false, "2028.1.1"]] as const) {
      const dir = home();
      mkdirSync(join(dir, "2027.1.1", "yt_dlp"), { recursive: true });
      writeFileSync(join(dir, "2027.1.1", "yt_dlp", "version.py"), "v");
      writeFileSync(join(dir, "state.json"), JSON.stringify({ active: "2027.1.1", auto: false }));
      const e = new Engine();
      e.broken = broken;
      const u = new YtDlpUpdater(dir, e);
      await u.start(builtIn);
      expect(e.started.at(-1)).toBe("");
      expect(JSON.parse(readFileSync(join(dir, "state.json"), "utf8"))).toEqual({ auto: false });
      expect(u.auto).toBe(false);
    }
  });
});
