import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { StreamResolver } from "../src/engine/resolver.js";
import { FakeYt, ID, sleep, until } from "./fake.js";

describe("looking songs up", () => {
  it("shares one lookup, then remembers the address", async () => {
    const yt = new FakeYt();
    const r = new StreamResolver(yt);
    const [a, b] = await Promise.all([r.resolve(ID(1)), r.resolve(ID(1))]);
    expect(a).toBe(b);
    expect(await r.resolve(ID(1))).toBe(a);
    expect(yt.asked).toHaveLength(1);
  });

  it("makes a prefetch urgent when its song is clicked", async () => {
    const yt = new FakeYt(30);
    const r = new StreamResolver(yt);
    r.prefetch([ID(1), ID(2), ID(3)]);
    await until(() => yt.asked.length === 1); // one at a time
    r.focus(ID(1));
    r.focus(ID(3)); // not started yet: must not wait for the others
    await sleep(10);
    expect(yt.asked.map((a) => [a.id, a.background, a.promoted])).toEqual([[ID(1), true, true], [ID(3), false, false]]);
    await r.resolve(ID(3));
    expect(yt.asked.filter((a) => a.id === ID(3))).toHaveLength(1);
  });

  it("stops looking up songs the user skipped, and only those", async () => {
    const yt = new FakeYt(30);
    const r = new StreamResolver(yt);
    r.prefetch([ID(9)]);
    r.focus(ID(1));
    const skipped = r.resolve(ID(1));
    r.focus(ID(2));
    await expect(skipped).rejects.toThrow("cancelled");
    await r.resolve(ID(2));
    expect(yt.asked.find((a) => a.id === ID(1))!.cancelled).toBe(true);
    expect(yt.asked.find((a) => a.id === ID(9))!.cancelled).toBe(false);
  });

  it("starts a new session after a refusal, and uses the slow method only after two", async () => {
    const yt = new FakeYt();
    const r = new StreamResolver(yt);
    for (let i = 0; i < 3; i++) r.reject(ID(1), await r.resolve(ID(1)));
    expect(yt.asked.map((a) => a.mode)).toEqual(["fast", "fast", "full"]);
    expect(yt.renewed).toEqual([0, 1, 2]);
  });

  it("falls back to the slow method on an error, but not for a video that is gone", async () => {
    const yt = new FakeYt();
    yt.fail = (id, mode) => (id === ID(2) ? "Video unavailable" : mode === "fast" ? "yt-dlp is confused" : null);
    const r = new StreamResolver(yt);
    await r.resolve(ID(1));
    await expect(r.resolve(ID(2))).rejects.toThrow("Video unavailable");
    expect(yt.asked.map((a) => [a.id, a.mode])).toEqual([[ID(1), "fast"], [ID(1), "full"], [ID(2), "fast"]]);
  });

  it("keeps addresses over a restart until they expire", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "hs-")), "streams.json");
    const yt = new FakeYt();
    const first = new StreamResolver(yt, file);
    const s = await first.resolve(ID(1));
    (await first.resolve(ID(2))).expiresAt = Date.now() + 60_000; // about to expire
    await sleep(2_300);
    const again = new StreamResolver(yt, file);
    expect(again.peek(ID(1))?.url).toBe(s.url);
    expect(again.peek(ID(2))).toBeUndefined();
    // Refused after the restart: the session it came from means nothing any more.
    again.reject(ID(1), again.peek(ID(1))!);
    expect(yt.renewed).toEqual([]);
  });
});
