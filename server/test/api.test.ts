import { Readable } from "node:stream";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { openDb } from "../src/db.js";
import type { MusicSource, TrackDTO } from "../src/yt.js";

const T1: TrackDTO = { videoId: "aaaaaaaaaaa", title: "Song One", artist: "Artist", duration: 200, thumbnail: "x" };
const T2: TrackDTO = { videoId: "bbbbbbbbbbb", title: "Song Two", artist: "Artist", duration: 180, thumbnail: "y" };
const T3: TrackDTO = { videoId: "ddddddddddd", title: "Song Three", artist: "Artist", duration: 240, thumbnail: "z" };
const MIX: TrackDTO = { videoId: "ccccccccccc", title: "Top Hits 2026 Playlist", artist: "Mixer", duration: 3600, thumbnail: "m" };
const AUDIO = Buffer.from("0123456789abcdefghij");

let app: Awaited<ReturnType<typeof buildApp>>;
let calls: unknown[][] = [];
beforeEach(() => { calls = []; });

beforeAll(async () => {
  const note = (name: string) => (...a: unknown[]) => void calls.push([name, ...a]);
  const source: MusicSource = {
    search: async (q, limit, pool) => { calls.push(["search", q, limit, pool]); if (q === "broken") throw new Error("offline"); return [T1, T2, T3, MIX, T1]; },
    getMix: async () => [T1, T2, T3, MIX],
    focus: note("focus"),
    prepare: note("prepare"),
    prefetch: note("prefetch"),
    open: async (id, download) => { calls.push(["open", id, download]); if (id === T3.videoId) throw new Error("gone"); return { size: AUDIO.length, mime: "audio/mp4", read: (a, b) => Readable.from([AUDIO.subarray(a, b)]) }; },
    status: () => ({ version: "2026.12.12", auto: true, update: { phase: "idle", message: "" } }),
    setAutoUpdate: note("auto"),
    update: async () => void calls.push(["update"]),
  };
  app = await buildApp({ db: openDb(":memory:"), source });
});
afterAll(() => app.close());

const ticket = async (id: string, payload?: object) => (await app.inject({ method: "POST", url: `/api/stream/${id}/ticket`, payload })).json().url as string;

describe("streaming", () => {
  it("serves ranges with a ticket that fits one song", async () => {
    const url = await ticket(T1.videoId);
    expect(calls).toEqual([["focus", T1.videoId]]); // the lookup starts with the click
    const full = await app.inject({ url });
    expect([full.statusCode, full.headers["content-type"], full.rawPayload.equals(AUDIO)]).toEqual([200, "audio/mp4", true]);
    const part = await app.inject({ url, headers: { range: "bytes=5-9" } });
    expect([part.statusCode, part.body, part.headers["content-range"]]).toEqual([206, "56789", "bytes 5-9/20"]);
    expect((await app.inject({ url, headers: { range: "bytes=0-" } })).headers["content-length"]).toBe("20");
    expect((await app.inject({ url, headers: { range: "bytes=15-" } })).body).toBe("fghij");
    expect((await app.inject({ url, headers: { range: "bytes=-3" } })).body).toBe("hij");
    expect((await app.inject({ url, headers: { range: "bytes=99-" } })).statusCode).toBe(416);
    expect((await app.inject({ url: url.replace(T1.videoId, T2.videoId) })).statusCode).toBe(401);
    expect((await app.inject({ url: `/api/stream/${T1.videoId}?t=nonsense` })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/api/stream/bad!/ticket" })).statusCode).toBe(400);
    expect((await app.inject({ url: await ticket(T3.videoId) })).statusCode).toBe(502);
  });

  it("does not treat an offline download as a click", async () => {
    await app.inject({ url: await ticket(T1.videoId, { download: true }) });
    expect(calls).toEqual([["open", T1.videoId, true]]);
  });

  it("prepares the next songs when told that the current one is buffered", async () => {
    await app.inject({ method: "POST", url: `/api/stream/${T1.videoId}/buffered`, payload: { next: [T2.videoId, T3.videoId] } });
    await app.inject({ method: "POST", url: "/api/stream/prefetch", payload: { ids: [T2.videoId] } });
    expect(calls).toEqual([["prepare", T1.videoId, [T2.videoId, T3.videoId]], ["prefetch", [T2.videoId]]]);
    expect((await app.inject({ method: "POST", url: `/api/stream/${T1.videoId}/buffered`, payload: { next: ["../x"] } })).statusCode).toBe(400);
  });
});

describe("lists", () => {
  it("searches, and keeps an import out of the way of the user's own searches", async () => {
    expect((await app.inject({ url: "/api/search?q=hello" })).json().tracks).toHaveLength(5);
    await app.inject({ url: "/api/match?q=hello" });
    expect(calls).toEqual([["search", "hello", 20, undefined], ["search", "hello", 12, "import"]]);
    expect((await app.inject({ url: "/api/search?q=" })).statusCode).toBe(400);
    expect((await app.inject({ url: "/api/search?q=broken" })).statusCode).toBe(502);
  });

  it("fills a shelf with single songs, once an hour", async () => {
    for (let i = 0; i < 2; i++) expect((await app.inject({ url: "/api/shelf?q=pop" })).json().tracks.map((t: TrackDTO) => t.videoId)).toEqual([T1.videoId, T2.videoId, T3.videoId]);
    expect(calls).toHaveLength(1);
  });

  it("builds radio and personal shelves without repeats", async () => {
    expect((await app.inject({ url: `/api/radio/${T1.videoId}` })).json().tracks.map((t: TrackDTO) => t.videoId)).toEqual([T2.videoId, T3.videoId]);
    const feed = (await app.inject({ method: "POST", url: "/api/feed", payload: { seeds: [{ id: "eeeeeeeeeee", title: "Hello (Official Video)", why: "liked" }], exclude: [] } })).json();
    expect(feed.shelves.map((s: { title: string }) => s.title)).toEqual(["Made for you"]);
  });
});

describe("the music engine", () => {
  it("reports its version and takes the update settings", async () => {
    expect((await app.inject({ url: "/api/engine" })).json()).toMatchObject({ version: "2026.12.12", auto: true });
    await app.inject({ method: "PUT", url: "/api/engine/auto", payload: { on: false } });
    await app.inject({ method: "POST", url: "/api/engine/update" });
    expect(calls).toEqual([["auto", false], ["update"]]);
  });
});
