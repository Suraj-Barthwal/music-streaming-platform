import { unzipSync } from "fflate";

/** One song in an export. `ms` is 0 and `addedAt` empty when the file does not say. */
export interface Song {
  title: string;
  artists: string[];
  album: string;
  ms: number;
  addedAt: string;
  uri: string;
}
export interface SourceList {
  name: string;
  liked: boolean;
  songs: Song[];
}

/** The same song in two playlists has the same key, so it is looked up once. */
export const songKey = (s: Song) => s.uri || `${s.title.toLowerCase()}|${s.artists.join(",").toLowerCase()}|${Math.floor(s.ms / 1000)}`;

/** A file that cannot be used. The message is shown to the user. */
export class BadExport extends Error {}

export const MAX_FILE = 100 * 1024 * 1024;
const MAX_TEXT = 60 * 1024 * 1024;
const MAX_TOTAL = 200 * 1024 * 1024;
const MAX_FILES = 5_000;

/**
 * Reads Exportify's ZIP and CSV files, Spotify's own data download, and ordinary CSV files with a title and an artist.
 * `fileName` names a single playlist's CSV; `names` are the real playlist names, as far as they are known.
 */
export function readExport(file: Uint8Array, fileName: string, names: string[] = []): SourceList[] {
  if (!file.length) throw new BadExport("This file is empty.");
  if (file.length > MAX_FILE) throw new BadExport("This file is too big. Choose the ZIP or CSV with your playlists.");
  const lists = file[0] === 0x50 && file[1] === 0x4b ? readZip(file, names) : readOne(fileName, decode(file), names);
  // Spotify splits a big library over several files; nothing else should repeat.
  const merged = new Map<string, SourceList>();
  for (const l of lists) {
    const same = merged.get(`${l.liked}|${l.name}`);
    if (same) same.songs = same.songs.concat(l.songs);
    else merged.set(`${l.liked}|${l.name}`, { ...l });
  }
  const out = [...merged.values()].map((l) => {
    const seen = new Set<string>();
    return { ...l, songs: l.songs.filter((s) => !seen.has(songKey(s)) && seen.add(songKey(s))) };
  });
  const full = out.filter((l) => l.songs.length);
  if (!full.length) throw new BadExport("No songs were found in this file. Choose the ZIP or CSV from Exportify, Spotify's data download, or a CSV with title and artist columns.");
  return full.sort((a, b) => Number(b.liked) - Number(a.liked));
}

const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const wanted = (name: string) => /\.csv$/i.test(name) || /^(playlist|yourlibrary).*\.json$/i.test(name);

function readZip(file: Uint8Array, names: string[]): SourceList[] {
  let count = 0;
  let total = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(file, {
      filter: (f) => {
        if (f.name.endsWith("/") || f.name.startsWith("__MACOSX")) return false;
        if (++count > MAX_FILES) throw new BadExport("This ZIP file has too many files in it.");
        if (!wanted(baseName(f.name))) return false;
        // The unzipper never writes more than the size stated here, so these limits hold for a dishonest file too.
        if (f.originalSize > MAX_TEXT || (total += f.originalSize) > MAX_TOTAL) throw new BadExport("This ZIP file is too big.");
        return true;
      },
    });
  } catch (e) {
    throw e instanceof BadExport ? e : new BadExport("This ZIP file is damaged. Export or download it again.");
  }
  let bad: BadExport | undefined;
  const found = Object.entries(files).flatMap(([path, bytes]) => {
    // One odd file must not lose the rest.
    try {
      return readOne(baseName(path), decode(bytes), names);
    } catch (e) {
      if (!(e instanceof BadExport)) throw e;
      bad = e;
      return [];
    }
  });
  if (!found.length && bad) throw bad;
  return found;
}

const readOne = (name: string, text: string, names: string[]) => (text.trimStart().startsWith("{") ? readJson(text) : readCsv(name, text, names));

/** UTF-8 normally; Excel also writes UTF-16 and the old Windows alphabet. */
function decode(b: Uint8Array): string {
  if (b.length > MAX_TEXT) throw new BadExport("This file is too big.");
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    text = new TextDecoder("windows-1252").decode(b);
  }
  if (text.slice(0, 2_000).includes("\0")) throw new BadExport("This isn't a ZIP or CSV file.");
  return text.replace(/^\uFEFF/, "");
}

// ---- CSV ----

export function parseCsv(text: string): string[][] {
  const head = /[^\r\n]*\S[^\r\n]*/.exec(text)?.[0] ?? "";
  const count = (c: string) => head.split(c).length;
  const sep = [",", ";", "\t"].reduce((a, b) => (count(b) > count(a) ? b : a));
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endCell = () => { row.push(cell); cell = ""; };
  const endRow = () => { endCell(); if (row.some((c) => c.trim())) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !cell.trim()) { cell = ""; quoted = true; }
    else if (c === sep) endCell();
    else if (c === "\n") endRow();
    else if (c !== "\r") cell += c;
  }
  if (cell || row.length) endRow();
  return rows;
}

const TITLE = ["track name", "title", "song", "song name", "song title", "track title", "track", "name"];
const ARTIST = ["artist name(s)", "artist name", "artist names", "artist", "artists", "artist(s)", "singer", "performer"];
const ALBUM = ["album name", "album", "album title"];
const LENGTH = ["track duration (ms)", "duration (ms)", "duration_ms", "duration", "length", "time"];
const ADDED = ["added at", "added date", "date added"];
const LINK = ["track uri", "spotify uri", "uri", "track id", "spotify id", "spotify - id"];
const PLAYLIST = ["playlist name", "playlist"];

function readCsv(fileName: string, text: string, names: string[]): SourceList[] {
  const rows = parseCsv(text);
  if (!rows.length) throw new BadExport("This file is empty.");
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const body = rows.slice(1);
  const firstLink = body[0]?.[0] ?? "";
  if (firstLink.startsWith("spotify:album:")) return []; // Exportify's list of saved albums has no songs in it
  const col = (options: string[]) => options.map((o) => head.indexOf(o)).find((i) => i >= 0) ?? -1;
  // Exportify translates its column names into the user's language, but their order is always the same.
  const exportify = head.length >= 19 && (firstLink.startsWith("spotify:") || head[0] === "track uri");
  const [title, artist, album, len, added, link, playlist] = exportify ? [1, 3, 5, 12, 18, 0, -1] : [TITLE, ARTIST, ALBUM, LENGTH, ADDED, LINK, PLAYLIST].map(col);
  if (title < 0 || artist < 0 || title === artist) {
    if (head.length >= 19 && !body.length) return []; // an empty playlist, in another language
    throw new BadExport("This file needs a column called Title and one called Artist.");
  }
  const groups = new Map<string, Song[]>();
  for (const r of body) {
    const cell = (i: number) => (r[i] ?? "").trim();
    const name = cell(title);
    const uri = cell(link).startsWith("http") ? "" : cell(link);
    if (!name || uri.startsWith("spotify:episode:")) continue;
    const song = { title: name.slice(0, 300), artists: artists(cell(artist), exportify), album: cell(album).slice(0, 200), ms: length(cell(len), head[len] ?? "", exportify), addedAt: cell(added), uri };
    const list = cell(playlist);
    if (groups.has(list)) groups.get(list)!.push(song);
    else groups.set(list, [song]);
  }
  const base = fileName.replace(/\.csv$/i, "");
  return [...groups].map(([list, songs]) => {
    if (list) return { name: list.slice(0, 100), liked: isLiked(list), songs };
    // Exportify calls Liked Songs "Liked" in every language, and always exports it first.
    if (isLiked(base)) return { name: "Liked Songs", liked: true, songs };
    return { name: realName(base, names).slice(0, 100), liked: false, songs };
  });
}

const isLiked = (name: string) => ["liked songs", "liked"].includes(name.trim().toLowerCase().replaceAll("_", " "));

const artists = (cell: string, exportify: boolean) =>
  (exportify ? cell.split(/(?<!\\), /).map((a) => a.replaceAll("\\,", ",")) : cell.split(/\s*[,;]\s*/)).map((a) => a.trim().slice(0, 200)).filter(Boolean);

/** "3:45", seconds or milliseconds. */
function length(cell: string, head: string, ms: boolean): number {
  if (cell.includes(":")) {
    const parts = cell.split(":").map((p) => (p.trim() ? Number(p) : NaN));
    return parts.some(Number.isNaN) ? 0 : parts.reduce((sum, p) => sum * 60 + Math.trunc(p), 0) * 1000;
  }
  const n = Math.trunc(Number(cell));
  if (!(n > 0) || !Number.isFinite(n)) return 0;
  return ms || head.includes("ms") || n > 10_000 ? n : n * 1000;
}

/** What Exportify does to a playlist's name to make its file name. */
export const fileNameFor = (playlist: string) => playlist.replace(/[\u0000-\u001F\u007F/\\<>:;"|=,.?*[\] ]+/g, "_").toLowerCase();

function realName(base: string, names: string[]): string {
  const exact = names.find((n) => fileNameFor(n) === base);
  if (exact) return exact;
  // Two playlists whose names give the same file name become "mix" and "mix (1)".
  const copy = /^(.*) \((\d+)\)$/s.exec(base);
  if (copy) {
    const same = [...new Set(names)].filter((n) => fileNameFor(n) === copy[1]);
    if (same.length) return same[Number(copy[2])] ?? `${same[0]} (${copy[2]})`;
  }
  const plain = base.replaceAll("_", " ").trim() || "Playlist";
  return plain.charAt(0).toUpperCase() + plain.slice(1);
}

/**
 * The names seen on Exportify's page: table cells, and the text of its progress bar ("Exporting Liked…", in any language).
 * Liked Songs always comes first and is always called "Liked", which shows what surrounds the name.
 */
export function namesSeen(cells: string[], progress: string[]): string[] {
  const first = progress.find((p) => p.includes("Liked"));
  if (first === undefined) return cells;
  const i = first.indexOf("Liked");
  const before = first.slice(0, i);
  const after = first.slice(i + 5);
  return [...progress.filter((p) => p.length > before.length + after.length && p.startsWith(before) && p.endsWith(after)).map((p) => p.slice(before.length, p.length - after.length)), ...cells];
}

// ---- Spotify's own data download ----

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null);
const text = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function readJson(raw: string): SourceList[] {
  let root: Json | null = null;
  try { root = obj(JSON.parse(raw)); } catch { /* handled below */ }
  if (!root) throw new BadExport("This file is damaged. Download it again.");
  const song = (o: Json, title: string, artist: string, album: string, uri: string, addedAt: string): Song[] =>
    text(o[title]).trim() ? [{ title: text(o[title]).slice(0, 300), artists: [text(o[artist])].filter((a) => a.trim()), album: text(o[album]), ms: 0, addedAt, uri: text(o[uri]) }] : [];
  const lists = list(root.playlists).map(obj).filter((p) => p !== null).map((p) => ({
    name: (text(p.name).trim() ? text(p.name) : "Playlist").slice(0, 100),
    liked: false,
    songs: list(p.items).flatMap((i) => {
      const track = obj(obj(i)?.track);
      return track ? song(track, "trackName", "artistName", "albumName", "trackUri", text(obj(i)!.addedDate)) : [];
    }),
  }));
  const liked = list(root.tracks).flatMap((t) => (obj(t) ? song(obj(t)!, "track", "artist", "album", "uri", "") : []));
  return liked.length ? [...lists, { name: "Liked Songs", liked: true, songs: liked }] : lists;
}
