import { existsSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { AudioStore, CHUNK_BYTES, FREE_BYTES } from "../src/engine/audio.js";
import { StreamResolver } from "../src/engine/resolver.js";
import { audio, FakeCdn, FakeYt, ID, sleep, until } from "./fake.js";

const stores: AudioStore[] = [];
function setup(size?: number, max = 1 << 30, dir = mkdtempSync(join(tmpdir(), "hs-"))) {
  const yt = new FakeYt();
  const cdn = new FakeCdn(size);
  const store = new AudioStore(dir, max, new StreamResolver(yt), cdn.fetch);
  stores.push(store);
  return { yt, cdn, store, dir };
}
afterEach(() => stores.splice(0).forEach((s) => s.close()));
async function all(r: Readable): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const c of r) parts.push(c as Buffer);
  return Buffer.concat(parts);
}
const play = async (store: AudioStore, id: string, from = 0) => { store.focus(id); const s = await store.open(id); return s.read(from, s.size); };

describe("fetching audio", () => {
  it("asks for 1 MB first, then 10 MB pieces, and keeps the song", async () => {
    const { cdn, store, dir } = setup(25_000_000);
    const got = await all(await play(store, ID(1)));
    expect(got.equals(audio(ID(1), 25_000_000))).toBe(true);
    expect(cdn.requests.map((r) => [r.from, r.to + 1 - r.from])).toEqual([[0, FREE_BYTES], [FREE_BYTES, CHUNK_BYTES], [FREE_BYTES + CHUNK_BYTES, CHUNK_BYTES], [FREE_BYTES + 2 * CHUNK_BYTES, 25_000_000 - FREE_BYTES - 2 * CHUNK_BYTES]]);
    await until(() => existsSync(join(dir, `${ID(1)}.m4a`)));
    expect((await all((await store.open(ID(1))).read(5, 10))).equals(audio(ID(1), 10).subarray(5))).toBe(true);
    expect(cdn.requests).toHaveLength(4); // the second time came from disk
  });

  it("gets a new address on a 403 and goes on from the same byte", async () => {
    const { cdn, yt, store } = setup();
    cdn.limited.add(0);
    const got = await all(await play(store, ID(1)));
    expect(got.equals(audio(ID(1), cdn.size))).toBe(true);
    expect(cdn.requests.map((r) => [r.from, r.status, r.session])).toEqual([[0, 206, 0], [FREE_BYTES, 403, 0], [FREE_BYTES, 206, 1]]);
    expect(yt.renewed).toEqual([0]);
  });

  it("gives up on a song that is always refused", async () => {
    const { cdn, yt, store } = setup();
    cdn.refuse.add(ID(1));
    store.focus(ID(1));
    await expect(store.open(ID(1))).rejects.toThrow("403");
    expect(yt.asked.map((a) => a.mode)).toContain("full");
    expect(cdn.requests).toHaveLength(4);
    cdn.refuse.clear(); // later it works again
    expect((await all(await play(store, ID(1)))).length).toBe(cdn.size);
  });

  it("goes on after a cut connection", async () => {
    const { cdn, store } = setup();
    cdn.cutAfter = 300_000;
    const got = await all(await play(store, ID(1)));
    expect(got.equals(audio(ID(1), cdn.size))).toBe(true);
    expect(cdn.requests[1].from).toBeGreaterThanOrEqual(300_000);
  });

  it("jumps ahead without fetching everything before it, and fills the gap later", async () => {
    const { cdn, store, dir } = setup(30_000_000);
    cdn.delay = 10;
    const head = await play(store, ID(1));
    head.on("error", () => {}).resume();
    await sleep(60);
    head.destroy();
    const s = await store.open(ID(1));
    const t0 = Date.now();
    const jump = s.read(20_000_000, 20_100_000);
    expect((await all(jump)).equals(audio(ID(1), s.size).subarray(20_000_000, 20_100_000))).toBe(true);
    expect(Date.now() - t0).toBeLessThan(1_000);
    cdn.delay = 0;
    store.prepare(ID(1), []);
    await until(() => { store.prepare(ID(1), []); return existsSync(join(dir, `${ID(1)}.m4a`)); }, 15_000);
    expect((await all((await store.open(ID(1))).read(0, s.size))).equals(audio(ID(1), s.size))).toBe(true);
  }, 20_000);
});

describe("preparing and skipping", () => {
  it("prepares two addresses and only the start of the next song", async () => {
    const { cdn, yt, store } = setup();
    await all(await play(store, ID(1)));
    store.prepare(ID(1), [ID(2), ID(3)]);
    await until(() => cdn.sent >= cdn.size + FREE_BYTES && yt.asked.length === 3);
    await sleep(60);
    expect(yt.asked.map((a) => a.id).sort()).toEqual([ID(1), ID(2), ID(3)]);
    expect(cdn.of(ID(2)).map((r) => [r.from, r.to])).toEqual([[0, FREE_BYTES - 1]]);
    expect(cdn.of(ID(3))).toHaveLength(0);
    const got = await all(await play(store, ID(2)));
    expect(got.equals(audio(ID(2), cdn.size))).toBe(true);
    expect(cdn.of(ID(2)).map((r) => r.from)).toEqual([0, FREE_BYTES]);
  });

  it("never fetches a song twice at once, for the player and a download", async () => {
    const { cdn, store } = setup();
    store.focus(ID(1));
    const [a, b] = await Promise.all([store.open(ID(1)), store.open(ID(1), true)]);
    await Promise.all([all(a.read(0, a.size)), all(b.read(0, b.size))]);
    expect(cdn.requests).toHaveLength(2);
  });

  it("stops fetching a skipped song", async () => {
    const { cdn, store } = setup(60_000_000);
    cdn.delay = 5;
    const r = await play(store, ID(1));
    r.on("error", () => {}).resume();
    await sleep(50);
    r.destroy();
    store.focus(ID(2));
    await sleep(1_700);
    const before = cdn.of(ID(1)).length;
    cdn.delay = 0;
    await all((await store.open(ID(2))).read(0, 100));
    await sleep(200);
    expect(cdn.of(ID(1))).toHaveLength(before);
    expect(cdn.of(ID(1)).at(-1)!.to).toBeLessThan(60_000_000 - 1);
  });

  it("lets a clicked song go before a prefetch, and never waits for itself", async () => {
    const { cdn, store } = setup();
    await all(await play(store, ID(1)));
    cdn.delay = 15;
    store.prepare(ID(1), [ID(2)]);
    await until(() => cdn.of(ID(2)).length === 1);
    await sleep(40);
    // The song that is being prefetched is clicked: its own fetch must carry on, not pause.
    const got = await all(await play(store, ID(2)));
    expect(got.equals(audio(ID(2), cdn.size))).toBe(true);
  });

  it("does not let an offline download be stopped by a click elsewhere", async () => {
    const { cdn, store } = setup();
    cdn.delay = 5;
    const saving = store.open(ID(1), true).then((s) => all(s.read(0, s.size)));
    await sleep(3);
    store.focus(ID(2));
    expect((await saving).equals(audio(ID(1), cdn.size))).toBe(true);
  });
});

describe("the songs on disk", () => {
  it("deletes the oldest above the limit, and half-finished files at the start", async () => {
    const dir = mkdtempSync(join(tmpdir(), "hs-"));
    writeFileSync(join(dir, `${ID(7)}.part`), "x");
    const { store } = setup(2_000_000, 5_000_000, dir);
    expect(readdirSync(dir)).toEqual([]);
    for (const n of [1, 2, 3]) { await all(await play(store, ID(n))); await until(() => existsSync(join(dir, `${ID(n)}.m4a`))); await sleep(20); }
    expect(readdirSync(dir).sort()).toEqual([`${ID(2)}.m4a`, `${ID(3)}.m4a`]);
  });
});
