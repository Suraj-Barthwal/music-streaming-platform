import type { Track } from "../../api";
import type { Song } from "./exportReader";

/** Picks the YouTube result that is the same recording as a song from an export, by title, artist and length. Pure functions. */

export type Verdict = "FOUND" | "UNSURE" | "MISSING";
export interface Match {
  verdict: Verdict;
  track: Track | null;
}

// Words that make it another recording. If only one side has one, the two are not the same song.
const VERSIONS = [
  "live", "concert", "cover", "karaoke", "instrumental", "remix", "slowed", "reverb", "sped", "nightcore", "8d", "lofi", "lo fi", "acoustic", "unplugged", "ukulele",
  "mashup", "jukebox", "reaction", "teaser", "trailer", "promo", "tutorial", "bass boosted", "reprise", "demo", "rehearsal", "1 hour", "loop", "performs", "performance", "ringtone", "drumless", "dance practice", "choreography", "awards", "taylor s version",
];
const EXTRA = /\s*[(\[](?:from|feat|ft|with|remaster|.*remaster|.*version|bonus|deluxe|original).*?[)\]]/gi;
const TAIL = /\s+-\s+(?:from\b|feat|.*remaster|.*\bversion|.*soundtrack|single|bonus|original|.*\bedit\b|radio).*$/gi;
const FEAT = /\s+(?:feat|ft)\.?\s.*$/gi;

export const matchTitle = (title: string) => title.replace(EXTRA, "").replace(TAIL, "").replace(FEAT, "").trim() || title;

/** Two ways to ask YouTube: a plain one, and one with more detail for when that finds nothing certain. */
export function queries(s: Song): string[] {
  const title = matchTitle(s.title);
  const first = s.artists[0] ?? "";
  const album = matchTitle(s.album);
  const more = s.artists.length > 1 ? s.artists.slice(1, 3).join(" ") : album !== title ? album : "";
  return [...new Set([`${title} ${first}`, `${title} ${first} ${more} audio`].map((q) => q.replace(/\s+/g, " ").trim().slice(0, 200)))];
}

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
const words = (s: string) => plain(s).split(" ").filter(Boolean);
/** "Aasmaan" and "asman" are the same word spelled by ear. */
const sound = (w: string) => w.replace(/([a-z])\1+/g, "$1");

function alike(a: string, b: string): boolean {
  const x = sound(a);
  const y = sound(b);
  if (x === y) return true;
  if (Math.min(x.length, y.length) < 5 || Math.abs(x.length - y.length) > 1) return false;
  let i = 0;
  while (i < Math.min(x.length, y.length) && x[i] === y[i]) i++;
  return x.slice(i + (x.length >= y.length ? 1 : 0)) === y.slice(i + (y.length >= x.length ? 1 : 0));
}

function titleScore(want: string, title: string): number {
  const w = words(want);
  const c = words(title);
  if (!w.length || !c.length) return want.trim() === title.trim() ? 1 : 0;
  // Only on word boundaries, so that "Hell" is not found in "Hello".
  if (` ${c.join(" ")} `.includes(` ${w.join(" ")} `)) return 1;
  if (w.join("").length >= 6 && c.join("").includes(w.join(""))) return 0.95;
  return w.filter((a) => c.some((b) => alike(a, b))).length / w.length;
}

function artistScore(artists: string[], t: Track): number {
  const there = words(`${t.artist} ${t.title}`);
  const joined = there.join("");
  for (const [i, a] of artists.entries()) {
    const w = words(a);
    if (!w.length) continue;
    const whole = w.join("");
    if ((whole.length >= 5 && joined.includes(whole)) || w.every((x) => there.some((y) => alike(x, y)))) return i === 0 ? 1 : 0.85;
  }
  return 0;
}

const versions = (s: string) => VERSIONS.filter((v) => ` ${plain(s)} `.includes(` ${v} `));

/** `s.ms` is 0 when the export has no length. */
export function bestMatch(s: Song, found: Track[]): Match {
  const want = matchTitle(s.title);
  const mine = versions(s.title);
  // A word like "live" may be part of the song's own name, or of the album it comes from.
  const allowed = new Set([...mine, ...versions(want), ...versions(s.album)]);
  let pick: Match = { verdict: "MISSING", track: null };
  let top = 0;
  found.forEach((t, i) => {
    const title = titleScore(want, t.title);
    const artist = artistScore(s.artists, t);
    const off = s.ms > 0 && t.duration > 0 ? Math.abs(t.duration - s.ms / 1000) : null;
    const time = off === null ? 0.6 : off <= 3 ? 1 : off <= 8 ? 0.85 : off <= 15 ? 0.6 : off <= 40 ? 0.2 : 0;
    const theirs = versions(t.title);
    const clash = theirs.some((v) => !allowed.has(v)) || mine.some((v) => !theirs.includes(v));
    const same = title >= 0.8 && (artist > 0 || !s.artists.length);
    let verdict: Verdict;
    if (same && !clash && (off === null || off <= 15)) verdict = "FOUND";
    else if (off !== null && off > 150) return;
    else if (same || (title >= 0.6 && artist > 0) || (title >= 0.8 && off !== null && off <= 4)) verdict = "UNSURE";
    else return;
    const own = s.artists.some((a) => plain(a) === plain(t.artist)) ? 0.04 : 0;
    const score = (verdict === "FOUND" ? 1 : 0) + 0.45 * title + 0.25 * artist + 0.3 * time - (clash ? 0.3 : 0) + own - 0.006 * i;
    if (score > top) {
      top = score;
      pick = { verdict, track: t };
    }
  });
  return pick;
}
