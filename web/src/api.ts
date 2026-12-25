import { libraryApi } from "./lib/libraryApi";
import { cleanTracks } from "./lib/cleanTitle";
import { localEngine, USE_LOCAL_ENGINE } from "./lib/engine";

export const BASE: string = import.meta.env.VITE_API_URL ?? "";

export interface Track {
  videoId: string;
  title: string;
  artist: string;
  duration: number;
  thumbnail: string;
}
export interface PlaylistSummary {
  id: number;
  name: string;
  description: string;
  trackCount: number;
  cover: string | null;
}
export interface PlaylistDetail {
  id: number;
  name: string;
  description: string;
  tracks: Track[];
}
export interface Shelf {
  id: string;
  title: string;
  tracks: Track[];
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; raw?: boolean } = {}): Promise<T> {
  const method = init.method ?? "GET";
  const tidy = init.raw ? <D,>(d: D) => d : cleanTracks;

  // Playlists, likes and history live in Supabase.
  const local = await libraryApi(method, path, init.body);
  if (local) return cleanTracks(local.data) as T;

  // Standalone Android build: the music engine runs on the phone itself.
  if (USE_LOCAL_ENGINE) {
    const r = await localEngine(method, path, init.body);
    if (r) return tidy(r.data) as T;
  }

  // Everything else (search, shelves, streaming) goes to the music server.
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: init.body !== undefined ? { "content-type": "application/json" } : {},
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(res.status, data.error ?? `Request failed (${res.status})`);
  }
  if (res.status === 204) return undefined as T;
  return tidy(await res.json()) as T;
}

export const fmtTime = (s: number) => {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
};