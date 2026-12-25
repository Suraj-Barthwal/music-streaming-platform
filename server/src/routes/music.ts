import { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { VIDEO_ID, TrackDTO } from "../yt.js";

// Search results are full of hour-long mixes and playlists; keep only single songs.
const MIX = /\b(playlist|mix|hours?|hrs?|compilation|jukebox|non[- ]?stop|full album|top \d+)\b/i;
const isSong = (t: TrackDTO) => t.duration >= 90 && t.duration <= 480 && !MIX.test(t.title);

export const musicRoutes: FastifyPluginAsync = async (app) => {
  const auth = { preHandler: app.authenticate };

  app.get("/search", auth, async (req, reply) => {
    const { q } = z.object({ q: z.string().trim().min(1).max(100) }).parse(req.query);
    try {
      const tracks = await app.source.search(q, 20);
      return { tracks };
    } catch (e) {
      req.log.warn(e);
      return reply.code(502).send({ error: "Music provider unavailable" });
    }
  });

  // Import: candidates for one song of a playlist. Its own queue, so a long import never holds up anything else.
  app.get("/match", auth, async (req, reply) => {
    const { q } = z.object({ q: z.string().trim().min(1).max(200) }).parse(req.query);
    try {
      return { tracks: await app.source.search(q, 12, "import") };
    } catch (e) {
      req.log.warn(e);
      return reply.code(502).send({ error: "Music provider unavailable" });
    }
  });

  async function songs(query: string): Promise<TrackDTO[]> {
    const seen = new Set<string>();
    return (await app.source.search(query, 30, "catalog")).filter(isSong).filter((t) => !seen.has(t.videoId) && seen.add(t.videoId)).slice(0, 12);
  }

  // One row of songs for Home. The app decides what to ask for: general shelves, interests, a favourite artist.
  const rows = new Map<string, { exp: number; tracks: TrackDTO[] }>();
  app.get("/shelf", auth, async (req, reply) => {
    const { q } = z.object({ q: z.string().trim().min(1).max(200) }).parse(req.query);
    const hit = rows.get(q);
    if (hit && hit.exp > Date.now()) return { tracks: hit.tracks };
    try {
      const tracks = await songs(q);
      if (rows.size > 300) rows.clear();
      rows.set(q, { exp: Date.now() + 3600_000, tracks });
      return { tracks };
    } catch (e) {
      if (hit) return { tracks: hit.tracks };
      req.log.warn(e);
      return reply.code(502).send({ error: "Music provider unavailable" });
    }
  });

  // Autoplay radio: YouTube's Mix for a song, tidied. The player appends these after the song you picked.
  app.get("/radio/:videoId", auth, async (req, reply) => {
    const { videoId } = req.params as { videoId: string };
    if (!VIDEO_ID.test(videoId)) return reply.code(400).send({ error: "Invalid video id" });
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

  // Personal feed. The app sends the starting songs and what to skip, because the library now lives in Supabase.
  app.post("/feed", auth, async (req) => {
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

    const lists = await Promise.all(seeds.map((s) => app.source.getMix(s.id, 30).catch(() => [] as TrackDTO[])));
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
    return { shelves, tracks: mix };
  });

  const videoId = z.string().regex(VIDEO_ID);

  // The results on screen: look up the likeliest clicks ahead of time.
  app.post("/stream/prefetch", auth, async (req, reply) => {
    const { ids } = z.object({ ids: z.array(videoId).max(4) }).parse(req.body);
    app.source.prefetch(ids);
    return reply.code(202).send({ ok: true });
  });

  // The player says when the current song is safely buffered. Only then are the rest of it and the next songs fetched.
  app.post("/stream/:videoId/buffered", auth, async (req, reply) => {
    const id = videoId.parse((req.params as { videoId: string }).videoId);
    const { next } = z.object({ next: z.array(videoId).max(2) }).parse(req.body);
    app.source.prepare(id, next);
    return reply.code(202).send({ ok: true });
  });

  // The <audio> element cannot send an Authorization header, so playback uses a track-scoped ticket in the address.
  // Asking for one is also the moment of the click, so the lookup starts right here.
  app.post("/stream/:videoId/ticket", auth, async (req, reply) => {
    const { videoId } = req.params as { videoId: string };
    if (!VIDEO_ID.test(videoId)) return reply.code(400).send({ error: "Invalid video id" });
    const { download } = z.object({ download: z.boolean().default(false) }).parse(req.body ?? {});
    if (!download) app.source.focus(videoId);
    const ticket = app.jwt.sign({ sub: "local", typ: "stream", vid: videoId }, { expiresIn: "12h" });
    return { url: `/api/stream/${videoId}?t=${ticket}${download ? "&download=1" : ""}` };
  });

  app.get("/stream/:videoId", async (req, reply) => {
    const { videoId } = req.params as { videoId: string };
    const { t, download } = z.object({ t: z.string(), download: z.string().optional() }).parse(req.query);
    try {
      const p = app.jwt.verify<{ typ: string; vid?: string }>(t);
      if (p.typ !== "stream" || p.vid !== videoId) throw new Error("scope");
    } catch {
      return reply.code(401).send({ error: "Invalid stream ticket" });
    }

    const t0 = Date.now();
    let song;
    try {
      song = await app.source.open(videoId, !!download);
    } catch (e) {
      req.log.error({ err: (e as Error).message, videoId }, "could not fetch audio");
      return reply.code(502).send({ error: "Could not fetch audio" });
    }
    const { size, mime } = song;
    if (reply.raw.destroyed) return reply; // skipped meanwhile
    console.info(`[audio] ${videoId} first bytes ready at ${Date.now() - t0} ms`);
    reply.header("content-type", mime).header("accept-ranges", "bytes").header("cache-control", "no-store");

    const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ""));
    if (!m || (m[1] === "" && m[2] === "")) {
      return reply.code(200).header("content-length", size).send(song.read(0, size));
    }
    const start = m[1] === "" ? Math.max(size - Number(m[2]), 0) : Number(m[1]);
    const end = m[1] === "" || m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
    if (start >= size || start > end) return reply.code(416).header("content-range", `bytes */${size}`).send();
    return reply
      .code(206)
      .header("content-range", `bytes ${start}-${end}/${size}`)
      .header("content-length", end - start + 1)
      .send(song.read(start, end + 1));
  });

  app.get("/engine", auth, async () => app.source.status());
  app.post("/engine/update", auth, async () => {
    void app.source.update();
    return app.source.status();
  });
  app.put("/engine/auto", auth, async (req) => {
    app.source.setAutoUpdate(z.object({ on: z.boolean() }).parse(req.body).on);
    return app.source.status();
  });
};
