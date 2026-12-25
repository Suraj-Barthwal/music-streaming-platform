import type { PlaylistDetail, PlaylistSummary, Track } from "../api";
import type { ImportRepo } from "./spotify/importer";
import { supabase } from "./supabase";

interface TrackRow { video_id: string; title: string; artist: string; duration: number; thumbnail: string }
const toTrack = (r: TrackRow): Track => ({ videoId: r.video_id, title: r.title, artist: r.artist, duration: r.duration, thumbnail: r.thumbnail });
const one = <T>(v: T | T[] | null | undefined): T | undefined => (Array.isArray(v) ? v[0] : v ?? undefined);
const check = (error: { message: string } | null) => {
  if (error) throw new Error(error.message);
};
const isTrack = (b: unknown): b is Track => !!b && typeof b === "object" && typeof (b as Track).videoId === "string";

const saveTrack = (t: Track) => saveTracks([t]);
async function saveTracks(tracks: Track[]) {
  const rows = [...new Map(tracks.map((t) => [t.videoId, t])).values()].map((t) => ({ video_id: t.videoId, title: t.title.slice(0, 300), artist: t.artist.slice(0, 200), duration: Math.round(t.duration) || 0, thumbnail: t.thumbnail ?? "" }));
  const { error } = await supabase.from("tracks").upsert(rows, { onConflict: "video_id", ignoreDuplicates: true });
  check(error);
}

/** Supabase returns at most 1,000 rows at a time, so long lists are read in pages. */
const PAGE = 1_000;
async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const { data, error } = await page(out.length, out.length + PAGE - 1);
    check(error);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}
type WithTrack = { tracks: TrackRow | TrackRow[] | null };
const tracksOf = (rows: WithTrack[]) => rows.map((r) => one(r.tracks)).filter((t): t is TrackRow => !!t).map(toTrack);

const likedTracks = async () =>
  tracksOf(await all<WithTrack>((a, b) => supabase.from("likes").select("created_at,tracks(*)").order("created_at", { ascending: false }).order("video_id").range(a, b)));
const playlistTracks = async (id: number) =>
  tracksOf(await all<WithTrack>((a, b) => supabase.from("playlist_tracks").select("position,tracks(*)").eq("playlist_id", id).order("position").order("video_id").range(a, b)));
const touch = async (id: number) => void (await supabase.from("playlists").update({ updated_at: new Date().toISOString() }).eq("id", id));

/** The many-songs-at-once calls that the Spotify import uses. */
export const importRepo: ImportRepo = {
  likes: likedTracks,
  // Ones that are already liked keep their own time.
  async likeAll(songs) {
    await saveTracks(songs.map((s) => s.track));
    const { data } = await supabase.auth.getSession();
    const user_id = data.session?.user.id;
    if (!user_id) throw new Error("signed out");
    check((await supabase.from("likes").upsert(songs.map((s) => ({ user_id, video_id: s.track.videoId, created_at: s.at })), { onConflict: "user_id,video_id", ignoreDuplicates: true })).error);
  },
  async unlike(videoId) {
    check((await supabase.from("likes").delete().eq("video_id", videoId)).error);
  },
  async exists(id) {
    const { data, error } = await supabase.from("playlists").select("id").eq("id", id);
    check(error);
    return !!data?.length;
  },
  async imported(name, note) {
    const { data, error } = await supabase.from("playlists").select("id").eq("name", name).eq("description", note).order("id").limit(1);
    check(error);
    return data?.[0]?.id ?? null;
  },
  async create(name, note) {
    const { data, error } = await supabase.from("playlists").insert({ name, description: note }).select("id").single();
    check(error);
    return data!.id;
  },
  tracks: playlistTracks,
  async addAll(id, songs) {
    await saveTracks(songs.map((s) => s.track));
    check((await supabase.from("playlist_tracks").upsert(songs.map((s) => ({ playlist_id: id, video_id: s.track.videoId, position: s.position })), { onConflict: "playlist_id,video_id", ignoreDuplicates: true })).error);
    await touch(id);
  },
  async remove(id, videoId) {
    check((await supabase.from("playlist_tracks").delete().eq("playlist_id", id).eq("video_id", videoId)).error);
  },
};

type Result = { data: unknown } | null;

/** Handles playlist, like and history requests with Supabase. Returns null for anything else (sent to the music server). */
export async function libraryApi(method: string, path: string, body: unknown): Promise<Result> {
  const seg = path.split("?")[0].split("/").filter(Boolean);

  if (seg[0] === "playlists") {
    if (seg.length === 1 && method === "GET") {
      // Counts and first covers only: a big library would otherwise send every song each time.
      type Row = { id: number; name: string; description: string; playlist_tracks: { count: number }[]; cover: { tracks: { thumbnail: string } | { thumbnail: string }[] | null }[] };
      const rows = await all<Row>((a, b) =>
        supabase
          .from("playlists")
          .select("id,name,description,playlist_tracks(count),cover:playlist_tracks(position,tracks(thumbnail))")
          .order("updated_at", { ascending: false })
          .order("id", { ascending: false })
          .order("position", { referencedTable: "cover" })
          .limit(1, { referencedTable: "cover" })
          .range(a, b));
      const playlists: PlaylistSummary[] = rows.map((r) => ({ id: r.id, name: r.name, description: r.description, trackCount: r.playlist_tracks[0]?.count ?? 0, cover: one(r.cover[0]?.tracks)?.thumbnail || null }));
      return { data: { playlists } };
    }
    if (seg.length === 1 && method === "POST") {
      const name = String((body as { name?: string })?.name ?? "").trim().slice(0, 100);
      if (!name) throw new Error("Playlist name is required");
      const { data, error } = await supabase.from("playlists").insert({ name }).select("id,name,description").single();
      check(error);
      const p: PlaylistSummary = { id: data!.id, name: data!.name, description: data!.description, trackCount: 0, cover: null };
      return { data: p };
    }

    const id = Number(seg[1]);
    if (!Number.isInteger(id)) return null;

    if (seg.length === 2 && method === "GET") {
      const { data, error } = await supabase
        .from("playlists")
        .select("id,name,description")
        .eq("id", id)
        .maybeSingle();
      check(error);
      if (!data) throw new Error("Playlist not found");
      const detail: PlaylistDetail = { id: data.id, name: data.name, description: data.description, tracks: await playlistTracks(id) };
      return { data: detail };
    }
    if (seg.length === 2 && (method === "PATCH" || method === "PUT")) {
      const b = (body ?? {}) as { name?: string; description?: string };
      const patch: Record<string, string> = { updated_at: new Date().toISOString() };
      if (typeof b.name === "string" && b.name.trim()) patch.name = b.name.trim().slice(0, 100);
      if (typeof b.description === "string") patch.description = b.description;
      const { error } = await supabase.from("playlists").update(patch).eq("id", id);
      check(error);
      return { data: { ok: true } };
    }
    if (seg.length === 2 && method === "DELETE") {
      const { error } = await supabase.from("playlists").delete().eq("id", id);
      check(error);
      return { data: undefined };
    }
    if (seg[2] === "tracks" && seg.length === 3 && method === "POST") {
      if (!isTrack(body)) throw new Error("Invalid track");
      await saveTrack(body);
      const { data: last } = await supabase.from("playlist_tracks").select("position").eq("playlist_id", id).order("position", { ascending: false }).limit(1);
      const position = (last?.[0]?.position ?? -1) + 1;
      const { error } = await supabase.from("playlist_tracks").insert({ playlist_id: id, video_id: body.videoId, position });
      if (error?.code === "23505") return { data: { added: false } };
      check(error);
      await supabase.from("playlists").update({ updated_at: new Date().toISOString() }).eq("id", id);
      return { data: { added: true } };
    }
    if (seg[2] === "tracks" && seg.length === 4 && method === "DELETE") {
      const { error } = await supabase.from("playlist_tracks").delete().eq("playlist_id", id).eq("video_id", seg[3]);
      check(error);
      return { data: undefined };
    }
    return null;
  }

  if (seg[0] === "library" && seg[1] === "likes") {
    if (seg.length === 2 && method === "GET") {
      return { data: { tracks: await likedTracks() } };
    }
    if (seg.length === 3 && method === "PUT") {
      if (!isTrack(body)) throw new Error("Invalid track");
      await saveTrack(body);
      const { error } = await supabase.from("likes").insert({ video_id: body.videoId });
      if (error && error.code !== "23505") check(error);
      return { data: undefined };
    }
    if (seg.length === 3 && method === "DELETE") {
      const { error } = await supabase.from("likes").delete().eq("video_id", seg[2]);
      check(error);
      return { data: undefined };
    }
    return null;
  }

  if (seg[0] === "library" && seg[1] === "history") {
    if (method === "GET") {
      const { data, error } = await supabase.from("history").select("id,tracks(*)").order("id", { ascending: false }).limit(50);
      check(error);
      return { data: { tracks: tracksOf((data ?? []) as unknown as WithTrack[]) } };
    }
    if (method === "POST") {
      if (!isTrack(body)) return { data: undefined };
      await saveTrack(body);
      const { error } = await supabase.from("history").insert({ video_id: body.videoId });
      check(error);
      return { data: undefined };
    }
  }
  return null;
}