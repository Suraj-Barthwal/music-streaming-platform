import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { openDb } from "../src/db.js";
import type { MusicSource, TrackDTO } from "../src/yt.js";

const T1: TrackDTO = { videoId: "aaaaaaaaaaa", title: "Song One", artist: "Artist", duration: 200, thumbnail: "x" };
const T2: TrackDTO = { videoId: "bbbbbbbbbbb", title: "Song Two", artist: "Artist", duration: 180, thumbnail: "y" };
const T3: TrackDTO = { videoId: "ddddddddddd", title: "Song Three", artist: "Artist", duration: 240, thumbnail: "z" };
const MIX: TrackDTO = { videoId: "ccccccccccc", title: "Top Hits 2026 Playlist", artist: "Mixer", duration: 3600, thumbnail: "m" };

let app: Awaited<ReturnType<typeof buildApp>>;
const AUDIO = Buffer.from("0123456789abcdefghij");
const dir = mkdtempSync(join(tmpdir(), "hs-test-"));
const audioPath = join(dir, "a.m4a");

beforeAll(async () => {
  writeFileSync(audioPath, AUDIO);
  const source: MusicSource = {
    search: async (q) => (q === "none" ? [] : q.includes("official audio") ? [T1, T2, T3, MIX] : q.includes("best songs") ? [T3, T2, T1] : [T1, T2]),
    getAudio: async () => ({ path: audioPath, mime: "audio/mp4" }),
  };
  app = await buildApp({ db: openDb(":memory:"), source });
});
afterAll(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

async function register(email: string) {
  const r = await app.inject({ method: "POST", url: "/api/auth/register", payload: { email, password: "password123", username: "tester" } });
  expect(r.statusCode).toBe(201);
  return r.json() as { accessToken: string; refreshToken: string };
}
const authed = (t: string) => ({ authorization: `Bearer ${t}` });

describe("auth", () => {
  it("rejects duplicate email, bad login and unauthenticated access", async () => {
    await register("a@test.dev");
    const dup = await app.inject({ method: "POST", url: "/api/auth/register", payload: { email: "A@test.dev", password: "password123", username: "x1" } });
    expect(dup.statusCode).toBe(409);
    const bad = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: "a@test.dev", password: "wrongpass1" } });
    expect(bad.statusCode).toBe(401);
    expect((await app.inject({ url: "/api/search?q=x" })).statusCode).toBe(401);
    const weak = await app.inject({ method: "POST", url: "/api/auth/register", payload: { email: "w@test.dev", password: "short", username: "w1" } });
    expect(weak.statusCode).toBe(400);
  });

  it("rotates refresh tokens (single use)", async () => {
    const { refreshToken } = await register("r@test.dev");
    const ok = await app.inject({ method: "POST", url: "/api/auth/refresh", payload: { refreshToken } });
    expect(ok.statusCode).toBe(200);
    const replay = await app.inject({ method: "POST", url: "/api/auth/refresh", payload: { refreshToken } });
    expect(replay.statusCode).toBe(401);
  });
});

describe("playlists & library", () => {
  it("creates playlists, adds/removes tracks and enforces ownership", async () => {
    const alice = await register("alice@test.dev");
    const bob = await register("bob@test.dev");
    const created = await app.inject({ method: "POST", url: "/api/playlists", headers: authed(alice.accessToken), payload: { name: "Road trip" } });
    const { id } = created.json();
    const add = await app.inject({ method: "POST", url: `/api/playlists/${id}/tracks`, headers: authed(alice.accessToken), payload: T1 });
    expect(add.statusCode).toBe(201);
    const again = await app.inject({ method: "POST", url: `/api/playlists/${id}/tracks`, headers: authed(alice.accessToken), payload: T1 });
    expect(again.json().added).toBe(false);
    await app.inject({ method: "POST", url: `/api/playlists/${id}/tracks`, headers: authed(alice.accessToken), payload: T2 });
    const got = (await app.inject({ url: `/api/playlists/${id}`, headers: authed(alice.accessToken) })).json();
    expect(got.tracks.map((t: TrackDTO) => t.videoId)).toEqual([T1.videoId, T2.videoId]);

    expect((await app.inject({ url: `/api/playlists/${id}`, headers: authed(bob.accessToken) })).statusCode).toBe(404);
    expect((await app.inject({ method: "DELETE", url: `/api/playlists/${id}`, headers: authed(bob.accessToken) })).statusCode).toBe(404);

    await app.inject({ method: "DELETE", url: `/api/playlists/${id}/tracks/${T1.videoId}`, headers: authed(alice.accessToken) });
    const after = (await app.inject({ url: `/api/playlists/${id}`, headers: authed(alice.accessToken) })).json();
    expect(after.tracks).toHaveLength(1);
    const list = (await app.inject({ url: "/api/playlists", headers: authed(alice.accessToken) })).json();
    expect(list.playlists[0]).toMatchObject({ name: "Road trip", trackCount: 1 });
  });

  it("likes and history are per-user", async () => {
    const u = await register("likes@test.dev");
    const other = await register("other@test.dev");
    expect((await app.inject({ method: "PUT", url: `/api/library/likes/${T1.videoId}`, headers: authed(u.accessToken), payload: T1 })).statusCode).toBe(204);
    expect((await app.inject({ url: "/api/library/likes", headers: authed(u.accessToken) })).json().tracks).toHaveLength(1);
    expect((await app.inject({ url: "/api/library/likes", headers: authed(other.accessToken) })).json().tracks).toHaveLength(0);
    await app.inject({ method: "POST", url: "/api/library/history", headers: authed(u.accessToken), payload: T1 });
    await app.inject({ method: "POST", url: "/api/library/history", headers: authed(u.accessToken), payload: T2 });
    await app.inject({ method: "POST", url: "/api/library/history", headers: authed(u.accessToken), payload: T1 });
    const h = (await app.inject({ url: "/api/library/history", headers: authed(u.accessToken) })).json().tracks;
    expect(h.map((t: TrackDTO) => t.videoId)).toEqual([T1.videoId, T2.videoId]);
    await app.inject({ method: "DELETE", url: `/api/library/likes/${T1.videoId}`, headers: authed(u.accessToken) });
    expect((await app.inject({ url: "/api/library/likes", headers: authed(u.accessToken) })).json().tracks).toHaveLength(0);
  });
});

describe("search & streaming", () => {
  it("searches and proxies audio with Range support using a scoped ticket", async () => {
    const u = await register("play@test.dev");
    const s = await app.inject({ url: "/api/search?q=hello", headers: authed(u.accessToken) });
    expect(s.json().tracks).toHaveLength(2);

    const { url } = (await app.inject({ method: "POST", url: `/api/stream/${T1.videoId}/ticket`, headers: authed(u.accessToken) })).json();
    const full = await app.inject({ url });
    expect(full.statusCode).toBe(200);
    expect(full.rawPayload.equals(AUDIO)).toBe(true);
    const part = await app.inject({ url, headers: { range: "bytes=5-9" } });
    expect(part.statusCode).toBe(206);
    expect(part.body).toBe("56789");
    expect((await app.inject({ url, headers: { range: "bytes=15-" } })).body).toBe("fghij");
    expect((await app.inject({ url, headers: { range: "bytes=-3" } })).body).toBe("hij");
    expect((await app.inject({ url, headers: { range: "bytes=99-" } })).statusCode).toBe(416);

    // ticket is bound to one video, and access tokens can't be used as tickets
    const wrongVideo = url.replace(T1.videoId, T2.videoId);
    expect((await app.inject({ url: wrongVideo })).statusCode).toBe(401);
    expect((await app.inject({ url: `/api/stream/${T1.videoId}?t=${u.accessToken}` })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/api/stream/bad!/ticket", headers: authed(u.accessToken) })).statusCode).toBe(400);
  });
});

describe("browse", () => {
  it("shows only real songs and adds a personalised shelf after listening", async () => {
    const u = await register("browse@test.dev");
    const first = (await app.inject({ url: "/api/browse", headers: authed(u.accessToken) })).json().shelves;
    expect(first.length).toBeGreaterThan(0);
    for (const shelf of first) expect(shelf.tracks.map((t: TrackDTO) => t.videoId)).not.toContain(MIX.videoId);
    expect(first.find((s: { id: string }) => s.id === "for-you")).toBeUndefined();

    await app.inject({ method: "POST", url: "/api/library/history", headers: authed(u.accessToken), payload: T1 });
    const after = (await app.inject({ url: "/api/browse", headers: authed(u.accessToken) })).json().shelves;
    expect(after[0]).toMatchObject({ id: "for-you", title: "More from Artist" });
  });
});
