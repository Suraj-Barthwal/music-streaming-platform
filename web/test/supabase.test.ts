import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Track } from "../src/api";

/** A stand-in for Supabase: the same addresses, the same 1,000-row limit. Touches no real account. */
const server = vi.hoisted(() => ({
  meta: {} as Record<string, unknown>,
  rows: 0,
  sent: [] as { method: string; path: string; body: unknown }[],
  offline: false,
}));
const user = () => ({ id: "u1", aud: "authenticated", email: "a@b.co", user_metadata: server.meta });
const json = (body: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

vi.hoisted(() => {
  const kept = new Map<string, string>();
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k), clear: () => kept.clear() };
  // Object.keys(localStorage) lists the stored keys, as in a browser.
  const local = new Proxy(storage, { ownKeys: () => [...kept.keys()], getOwnPropertyDescriptor: (_t, k) => (kept.has(String(k)) ? { enumerable: true, configurable: true } : undefined) });
  Object.assign(globalThis, { localStorage: local, window: Object.assign(new EventTarget(), { localStorage: local }) });
});

vi.mock("../src/lib/supabase", () => ({
  supabase: createClient("https://standin.supabase.co", "key", {
    auth: { persistSession: true, autoRefreshToken: false, storage: localStorage },
    global: {
      fetch: async (input, init) => {
        const u = new URL(String(input));
        const method = init?.method ?? "GET";
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        if (server.offline) throw new TypeError("Failed to fetch");
        server.sent.push({ method, path: u.pathname + u.search, body });
        if (u.pathname.endsWith("/token")) return json({ access_token: `${btoa('{"alg":"HS256"}')}.${btoa(JSON.stringify({ sub: "u1", exp: 9_999_999_999 }))}.x`, refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 9_999_999_999, user: user() });
        if (u.pathname.endsWith("/logout")) return json({}, 204);
        if (u.pathname.endsWith("/user")) {
          if (method === "PUT") Object.assign(server.meta, body.data);
          return json(user());
        }
        if (method !== "GET") return json([], 201);
        const from = Number(u.searchParams.get("offset") ?? 0);
        const n = Math.min(1_000, Number(u.searchParams.get("limit") ?? 1_000), Math.max(0, server.rows - from));
        return json(Array.from({ length: n }, (_, i) => ({ position: from + i, tracks: { video_id: `v${from + i}`, title: "T", artist: "A", duration: 1, thumbnail: "" } })));
      },
    },
  }),
}));

const { supabase } = await import("../src/lib/supabase");
const { authMessage, saveProfile, syncAccount, useAuth } = await import("../src/store/auth");
const { importRepo, libraryApi } = await import("../src/lib/libraryApi");

const settle = () => new Promise((r) => setTimeout(r, 30));
const logIn = async (meta: Record<string, unknown>) => {
  server.offline = false;
  await supabase.auth.signOut();
  localStorage.clear();
  await settle();
  server.meta = { ...meta };
  server.sent = [];
  await supabase.auth.signInWithPassword({ email: "a@b.co", password: "stand-in" });
  await settle();
  await syncAccount();
};

describe("the shared account", () => {
  it("brings an account from the older web app up to date for both apps", async () => {
    await logIn({ username: "S", onboarded: true, interests: ["Hindi", "Retro 90s"] });
    expect(useAuth.getState().user).toMatchObject({ username: "S", setup: "done", interests: ["hindi", "90s-bollywood"] });
    expect(server.meta).toEqual({ username: "S", onboarded: true, setup: "done", interests: ["hindi", "90s-bollywood"] });
  });

  it("does not show the setup again after Android finished it", async () => {
    await logIn({ setup: "done", interests: ["punjabi"] });
    expect(useAuth.getState().user?.setup).toBe("done");
    expect(server.meta.onboarded).toBe(true);
  });

  it("goes through the setup and writes both marks", async () => {
    await logIn({ username: "S", setup: "interests", onboarded: false });
    expect(useAuth.getState().user?.setup).toBe("interests");
    expect(await saveProfile({ setup: "spotify", interests: ["pop"] })).toBe(true);
    expect(server.meta).toMatchObject({ setup: "spotify", onboarded: false, interests: ["pop"] });
    await saveProfile({ setup: "done" });
    expect(server.meta).toMatchObject({ setup: "done", onboarded: true, interests: ["pop"] });
    const writes = server.sent.filter((s) => s.method === "PUT").length;
    await syncAccount();
    expect(server.sent.filter((s) => s.method === "PUT").length).toBe(writes); // nothing left to write
  });

  it("keeps changes made without internet, sends them later, and never goes back a step", async () => {
    await logIn({ setup: "interests", onboarded: false });
    server.offline = true;
    expect(await saveProfile({ setup: "spotify", interests: ["jazz"] })).toBe(false);
    expect(useAuth.getState().user).toMatchObject({ setup: "spotify", interests: ["jazz"] });
    server.offline = false;
    server.meta.setup = "done"; // meanwhile the phone finished the setup
    expect(await syncAccount()).toBe(true);
    expect(server.meta).toMatchObject({ setup: "done", onboarded: true, interests: ["jazz"] });
    expect(useAuth.getState().user?.setup).toBe("done");
  });

  it("takes over picks changed on the phone", async () => {
    await logIn({ setup: "done", onboarded: true, interests: ["pop"] });
    server.meta.interests = ["rock"];
    await syncAccount();
    expect(useAuth.getState().user?.interests).toEqual(["rock"]);
    expect(server.meta.interests).toEqual(["rock"]);
  });

  it("explains problems in plain words", () => {
    expect(authMessage(new Error("Invalid login credentials"))).toBe("Wrong email or password.");
    expect(authMessage(new Error("Token has expired or is invalid"))).toContain("code");
    expect(authMessage(new TypeError("Failed to fetch"))).toContain("internet");
  });
});

describe("the library in Supabase", () => {
  const t = (videoId: string): Track => ({ videoId, title: "x".repeat(400), artist: "A", duration: 1.6, thumbnail: "" });
  beforeEach(() => logIn({ setup: "done", onboarded: true }));

  it("reads beyond the 1,000-row limit", async () => {
    server.rows = 2_345;
    expect((await importRepo.tracks(1)).length).toBe(2_345);
    const r = (await libraryApi("GET", "/library/likes", undefined)) as { data: { tracks: Track[] } };
    expect(new Set(r.data.tracks.map((x) => x.videoId)).size).toBe(2_345);
    server.rows = 1_000; // exactly one page
    expect((await importRepo.likes()).length).toBe(1_000);
  });

  it("saves songs before pointing at them, and ignores ones that are there", async () => {
    server.sent = [];
    await importRepo.addAll(7, [{ track: t("a"), position: 3 }, { track: t("b"), position: 4 }]);
    const [tracks, places] = server.sent.filter((s) => s.method === "POST");
    expect(tracks.path).toContain("/tracks?on_conflict=video_id");
    expect((tracks.body as { title: string; duration: number }[])[0]).toMatchObject({ video_id: "a", duration: 2, title: "x".repeat(300) });
    expect(places.path).toContain("/playlist_tracks?on_conflict=playlist_id%2Cvideo_id");
    expect(places.body).toEqual([{ playlist_id: 7, video_id: "a", position: 3 }, { playlist_id: 7, video_id: "b", position: 4 }]);
    server.sent = [];
    await importRepo.likeAll([{ track: t("a"), at: "2024-01-01T00:00:00.000Z" }]);
    expect(server.sent.at(-1)!.body).toEqual([{ user_id: "u1", video_id: "a", created_at: "2024-01-01T00:00:00.000Z" }]);
  });
});
