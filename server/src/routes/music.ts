import { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { createReadStream, statSync } from "node:fs";
import { Readable, Transform, pipeline } from "node:stream";
import { z } from "zod";
import { VIDEO_ID, TrackDTO } from "../yt.js";

const SHELVES = [
  { id: "hits", title: "Today's top hits", query: "top new songs this week official audio" },
  { id: "chill", title: "Chill vibes", query: "chill acoustic songs official audio" },
  { id: "workout", title: "Workout energy", query: "workout motivation songs official audio" },
  { id: "throwback", title: "Throwback hits", query: "2000s throwback hits official audio" },
  { id: "party", title: "Party starters", query: "party dance songs official audio" },
];

// Search results are full of hour-long mixes and playlists; keep only single songs.
const MIX = /\b(playlist|mix|hours?|hrs?|compilation|jukebox|non[- ]?stop|full album|top \d+)\b/i;
const isSong = (t: TrackDTO) => t.duration >= 90 && t.duration <= 480 && !MIX.test(t.title);

export const musicRoutes: FastifyPluginAsync = async (app) => {
  const auth = { preHandler: app.authenticate };

  app.get("/search", auth, async (req, reply) => {
    const { q } = z.object({ q: z.string().trim().min(1).max(100) }).parse(req.query);
    try {
      const tracks = await app.source.search(q, 20);
      // Look up the audio address of the top results in the background, so a click on one can start playing at once.
      for (const t of tracks.slice(0, 2)) app.source.getDirect?.(t.videoId).catch(() => {});
      return { tracks };
    } catch (e) {
      req.log.warn(e);
      return reply.code(502).send({ error: "Music provider unavailable" });
    }
  });

  async function songs(query: string): Promise<TrackDTO[]> {
    const seen = new Set<string>();
    return (await app.source.search(query, 30)).filter(isSong).filter((t) => !seen.has(t.videoId) && seen.add(t.videoId)).slice(0, 12);
  }

  // Autoplay radio: YouTube's Mix for a song, tidied. The player appends these after the song you picked.
  app.get("/radio/:videoId", auth, async (req, reply) => {
    const { videoId } = req.params as { videoId: string };
    if (!VIDEO_ID.test(videoId)) return reply.code(400).send({ error: "Invalid video id" });
    if (!app.source.getMix) return { tracks: [] };
    const mix = await app.source.getMix(videoId, 30).catch(() => [] as TrackDTO[]);
    const seen = new Set<string>([videoId]);
    const per = new Map<string, number>();
    const tracks = mix
      .filter(isSong)
      .filter((t) => {
        const c = per.get(t.artist) ?? 0;
        if (seen.has(t.videoId) || c >= 5) return false;
        seen.add(t.videoId);
        per.set(t.artist, c + 1);
        return true;
      })
      .slice(0, 25);
    return { tracks };
  });

  // Personal feed: YouTube's own Mix ("more like this") for songs you recently liked or played, merged and tidied.
  // Personal feed. The app sends the starting songs and what to skip, because the library now lives in Supabase.
  app.post("/feed", auth, async (req) => {
    const getMix = app.source.getMix?.bind(app.source);
    if (!getMix) return { shelves: [], tracks: [] };
    const body = z
      .object({
        seeds: z.array(z.object({ id: z.string().regex(VIDEO_ID), title: z.string().max(300), why: z.enum(["liked", "played"]) })).max(6),
        exclude: z.array(z.string().regex(VIDEO_ID)).max(800),
      })
      .parse(req.body);
    const seeds = body.seeds;
    if (!seeds.length) return { shelves: [], tracks: [] };

    // Do not suggest what you have just heard or already liked.
    const seen = new Set<string>([...seeds.map((s) => s.id), ...body.exclude]);

    const lists = await Promise.all(seeds.map((s) => getMix(s.id, 25).catch(() => [] as TrackDTO[])));
    const used = new Set<string>();
    const take = (tracks: TrackDTO[], n: number, perArtist: number) => {
      const out: TrackDTO[] = [];
      const per = new Map<string, number>();
      for (const t of tracks) {
        if (out.length >= n) break;
        const c = per.get(t.artist) ?? 0;
        if (!isSong(t) || seen.has(t.videoId) || used.has(t.videoId) || c >= perArtist) continue;
        per.set(t.artist, c + 1);
        used.add(t.videoId);
        out.push(t);
      }
      return out;
    };
    const clean = (s: string) => (s.replace(/[(\[][^)\]]*[)\]]/g, "").replace(/\s+/g, " ").trim() || s).slice(0, 48);

    const interleaved: TrackDTO[] = [];
    for (let i = 0; i < 25; i++) for (const l of lists) if (l[i]) interleaved.push(l[i]);
    const mix = take(interleaved, 20, 3);
    const shelves: { id: string; title: string; tracks: TrackDTO[] }[] = [];
    if (mix.length >= 3) shelves.push({ id: "feed-mix", title: "Made for you", tracks: mix });
    seeds.forEach((s, i) => {
      const tracks = take(lists[i], 12, 4);
      if (tracks.length >= 3) shelves.push({ id: `feed-${s.id}`, title: `Because you ${s.why} ${clean(s.title)}`, tracks });
    });
    for (const t of mix.slice(0, 2)) app.source.getDirect?.(t.videoId).catch(() => {}); // so a click starts quickly
    return { shelves, tracks: mix };
  });

  const shelfCache = new Map<string, { exp: number; tracks: TrackDTO[] }>();
  app.get("/browse", auth, async (req) => {
    const { artist } = z.object({ artist: z.string().trim().max(100).optional() }).parse(req.query);
    const forYou = async () => {
      if (!artist) return null;
      const row = { artist };
      try {
        return { id: "for-you", title: `More from ${row.artist}`, tracks: await songs(`${row.artist} best songs`) };
      } catch {
        return null;
      }
    };

    const generic = SHELVES.map(async (s) => {
      const hit = shelfCache.get(s.id);
      if (hit && hit.exp > Date.now()) return { id: s.id, title: s.title, tracks: hit.tracks };
      try {
        const tracks = await songs(s.query);
        shelfCache.set(s.id, { exp: Date.now() + 3600_000, tracks });
        return { id: s.id, title: s.title, tracks };
      } catch {
        return { id: s.id, title: s.title, tracks: hit?.tracks ?? [] };
      }
    });

    const shelves = await Promise.all([forYou(), ...generic]);
    return { shelves: shelves.filter((s): s is NonNullable<typeof s> => !!s && s.tracks.length >= 3) };
  });

  // The <audio> element cannot send an Authorization header, so playback uses a short-lived,
  // track-scoped ticket instead of exposing the user's access token in a URL.
  // Relay audio straight from the upstream URL so playback can start before a full download exists.
  // Returns false (nothing sent) on any problem, so the caller falls back to the cached-file path.
  async function relay(req: FastifyRequest, reply: FastifyReply, videoId: string): Promise<boolean> {
    const t0 = Date.now();
    const d = await app.source.getDirect!(videoId);
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 15_000);
    let up: Awaited<ReturnType<typeof fetch>>;
    try {
      up = await fetch(d.url, { headers: { ...d.headers, ...(req.headers.range ? { range: String(req.headers.range) } : {}) }, signal: ac.signal });
    } finally {
      clearTimeout(timer);
    }
    console.info(`[relay] ${videoId} upstream answered ${up.status} at ${Date.now() - t0}ms`);
    if ((up.status !== 200 && up.status !== 206) || !up.body) return false;
    req.raw.on("close", () => ac.abort());
    reply.code(up.status).header("content-type", d.mime).header("accept-ranges", "bytes").header("cache-control", "private, max-age=3600");
    for (const h of ["content-length", "content-range"]) {
      const v = up.headers.get(h);
      if (v) reply.header(h, v);
    }
    let first = true;
    const probe = new Transform({
      transform(chunk, _enc, cb) {
        if (first) {
          first = false;
          console.info(`[relay] ${videoId} first audio byte sent at ${Date.now() - t0}ms`);
        }
        cb(null, chunk);
      },
    });
    await reply.send(pipeline(Readable.fromWeb(up.body as never), probe, () => {}));
    return true;
  }

  // Prefetch: download a song into the cache ahead of time. At most 3 at once.
  const warming = new Set<string>();
  app.post("/stream/:videoId/warm", auth, async (req, reply) => {
    const { videoId } = req.params as { videoId: string };
    if (!VIDEO_ID.test(videoId)) return reply.code(400).send({ error: "Invalid video id" });
    if (app.source.peekAudio?.(videoId) || warming.has(videoId) || warming.size >= 2) return reply.code(202).send({ warming: false });
    warming.add(videoId);
    app.source.getDirect?.(videoId).catch(() => {}); // pre-resolve the direct URL so a click can relay at once
    app.source.getAudio(videoId).catch(() => {}).finally(() => warming.delete(videoId));
    return reply.code(202).send({ warming: true });
  });

  app.post("/stream/:videoId/ticket", auth, async (req, reply) => {
    const { videoId } = req.params as { videoId: string };
    if (!VIDEO_ID.test(videoId)) return reply.code(400).send({ error: "Invalid video id" });
    const ticket = app.jwt.sign({ sub: "local", typ: "stream", vid: videoId }, { expiresIn: "10m" });
    return { url: `/api/stream/${videoId}?t=${ticket}` };
  });

  app.get("/stream/:videoId", async (req, reply) => {
    const { videoId } = req.params as { videoId: string };
    const { t } = z.object({ t: z.string() }).parse(req.query);
    try {
      const p = app.jwt.verify<{ typ: string; vid?: string }>(t);
      if (p.typ !== "stream" || p.vid !== videoId) throw new Error("scope");
    } catch {
      return reply.code(401).send({ error: "Invalid stream ticket" });
    }

    if (!app.source.peekAudio?.(videoId) && app.source.getDirect) {
      const relayed = await relay(req, reply, videoId).catch((e) => {
        req.log.warn({ err: (e as Error).message, videoId }, "relay failed, falling back to download");
        return false;
      });
      if (relayed) {
        void app.source.getAudio(videoId).catch(() => {}); // fill the cache for next time
        return reply;
      }
    }

    let file;
    try {
      file = await app.source.getAudio(videoId);
    } catch (e) {
      req.log.error({ err: (e as Error).message, videoId }, "yt-dlp could not fetch audio");
      return reply.code(502).send({ error: "Could not fetch audio" });
    }
    const size = statSync(file.path).size;
    reply.header("content-type", file.mime).header("accept-ranges", "bytes").header("cache-control", "private, max-age=3600");

    const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ""));
    if (!m || (m[1] === "" && m[2] === "")) {
      return reply.code(200).header("content-length", size).send(createReadStream(file.path));
    }
    const start = m[1] === "" ? Math.max(size - Number(m[2]), 0) : Number(m[1]);
    const end = m[1] === "" || m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
    if (start >= size || start > end) return reply.code(416).header("content-range", `bytes */${size}`).send();
    return reply
      .code(206)
      .header("content-range", `bytes ${start}-${end}/${size}`)
      .header("content-length", end - start + 1)
      .send(createReadStream(file.path, { start, end }));
  });
};
