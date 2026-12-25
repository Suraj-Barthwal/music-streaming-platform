import type { Shelf, Track } from "../api";
import { today } from "./tastes";

/** What Home shows. The same rules as the Android app's MusicRules.kt, so both apps recommend alike. */

export interface ShelfSpec {
  id: string;
  title: string;
  query: string;
}

const SHELVES: ShelfSpec[] = [
  { id: "hits", title: "Today's top hits", query: "top new songs this week official audio" },
  { id: "chill", title: "Chill vibes", query: "chill acoustic songs official audio" },
  { id: "workout", title: "Workout energy", query: "gym song official music video" },
  { id: "throwback", title: "Throwback hits", query: "2000s throwback hits official audio" },
  { id: "party", title: "Party starters", query: "party dance songs official audio" },
];

/** Home's general shelves: the artist heard most, today's share of the picked interests, then a few for everyone. */
export function browseShelves(topArtist: string | null, interests: string[], day: number): ShelfSpec[] {
  const picks = today(interests, day)
    .filter((t) => !topArtist || t.name.toLowerCase() !== topArtist.toLowerCase())
    .map((t) => ({ id: `interest:${t.id}`, title: t.group === "ARTISTS" ? `More from ${t.name}` : t.name, query: t.query }));
  // The more there is of someone's own taste, the fewer general rows. This also keeps the number of searches level.
  const general = SHELVES.filter((s) => !picks.some((p) => p.id === `interest:${s.id}`)).slice(0, Math.max(1, SHELVES.length - picks.length));
  return [...(topArtist ? [{ id: `for-you:${topArtist}`, title: `More from ${topArtist}`, query: `${topArtist} best songs` }] : []), ...picks, ...general];
}

export interface Seed {
  id: string;
  title: string;
  why: "liked" | "played";
}

/** Up to four starting points: two recent likes first, then recent plays. */
export function seeds(liked: Track[], played: Track[]): Seed[] {
  const all = [...liked.slice(0, 2).map((t) => ({ t, why: "liked" as const })), ...played.slice(0, 4).map((t) => ({ t, why: "played" as const }))];
  const seen = new Set<string>();
  return all.filter(({ t }) => !seen.has(t.videoId) && seen.add(t.videoId)).slice(0, 4).map(({ t, why }) => ({ id: t.videoId, title: t.title.slice(0, 300), why }));
}

/** The artist heard most often in the last 30 plays. */
export function topArtist(plays: Track[]): string | null {
  const count = new Map<string, number>();
  for (const t of plays.slice(0, 30)) if (t.artist && t.artist !== "Unknown artist") count.set(t.artist, (count.get(t.artist) ?? 0) + 1);
  let top: string | null = null;
  for (const [a, n] of count) if (top === null || n > count.get(top)!) top = a;
  return top;
}

export const distinct = (tracks: Track[]) => {
  const seen = new Set<string>();
  return tracks.filter((t) => !seen.has(t.videoId) && seen.add(t.videoId));
};
export const epochDay = (d = new Date()) => Math.floor((d.getTime() - d.getTimezoneOffset() * 60_000) / 86_400_000);
export const isFull = (s: Shelf) => s.tracks.length >= 3;
