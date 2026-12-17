import { api, Shelf, Track } from "../api";

const MIX = /\b(playlist|mix|hours?|hrs?|compilation|jukebox|non[- ]?stop|full album|top \d+)\b/i;
const isSong = (t: Track) => t.duration >= 90 && t.duration <= 480 && !MIX.test(t.title);

/** One shelf per picked interest ("Because you like ..."), skipping songs in `exclude`. */
export async function interestShelves(interests: string[], max = 4, exclude: Set<string> = new Set()): Promise<Shelf[]> {
  const picked = [...interests].sort(() => Math.random() - 0.5).slice(0, max);
  const shelves = await Promise.all(
    picked.map(async (name) => {
      try {
        const r = await api<{ tracks: Track[] }>(`/search?q=${encodeURIComponent(name + " songs")}`);
        const seen = new Set<string>();
        const tracks = r.tracks
          .filter(isSong)
          .filter((t) => !exclude.has(t.videoId) && !seen.has(t.videoId) && seen.add(t.videoId))
          .slice(0, 12);
        return { id: `interest-${name}`, title: `Because you like ${name}`, tracks } as Shelf;
      } catch {
        return null;
      }
    }),
  );
  return shelves.filter((s): s is Shelf => !!s && s.tracks.length >= 3);
}