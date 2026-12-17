import { z } from "zod";
import type { DB } from "../db.js";
import type { TrackDTO } from "../yt.js";

export const trackSchema = z.object({
  videoId: z.string().regex(/^[\w-]{11}$/),
  title: z.string().min(1).max(300),
  artist: z.string().max(200).default(""),
  duration: z.number().int().min(0).max(86400).default(0),
  thumbnail: z.string().max(500).default(""),
});

export function upsertTrack(db: DB, t: TrackDTO) {
  db.prepare(
    `INSERT INTO tracks (video_id, title, artist, duration, thumbnail) VALUES (?,?,?,?,?)
     ON CONFLICT(video_id) DO UPDATE SET title=excluded.title, artist=excluded.artist,
       duration=excluded.duration, thumbnail=excluded.thumbnail`,
  ).run(t.videoId, t.title, t.artist, t.duration, t.thumbnail);
}

export const TRACK_COLS = "t.video_id AS videoId, t.title, t.artist, t.duration, t.thumbnail";
