import type { PlaylistDetail, PlaylistSummary, Track } from "../api";
import { supabase } from "./supabase";

interface TrackRow { video_id: string; title: string; artist: string; duration: number; thumbnail: string }
const toTrack = (r: TrackRow): Track => ({ videoId: r.video_id, title: r.title, artist: r.artist, duration: r.duration, thumbnail: r.thumbnail });
const one = <T>(v: T | T[] | null | undefined): T | undefined => (Array.isArray(v) ? v[0] : v ?? undefined);
const check = (error: { message: string } | null) => {
  if (error) throw new Error(error.message);
};
const isTrack = (b: unknown): b is Track => !!b && typeof b === "object" && typeof (b as Track).videoId === "string";

async function saveTrack(t: Track) {
  const { error } = await supabase.from("tracks").upsert(
    { video_id: t.videoId, title: t.title, artist: t.artist, duration: Math.round(t.duration) || 0, thumbnail: t.thumbnail ?? "" },
    { onConflict: "video_id", ignoreDuplicates: true },
  );
  check(error);
}

type Result = { data: unknown } | null;

/** Handles playlist, like and history requests with Supabase. Returns null for anything else (sent to the music server). */
export async function libraryApi(method: string, path: string, body: unknown): Promise<Result> {
  const seg = path.split("?")[0].split("/").filter(Boolean);

  if (seg[0] === "playlists") {
    if (seg.length === 1 && method === "GET") {
      const { data, error } = await supabase
        .from("playlists")
        .select("id,name,description,playlist_tracks(position,tracks(thumbnail))")
        .order("updated_at", { ascending: false });
      check(error);
      type Row = { id: number; name: string; description: string; playlist_tracks: { position: number; tracks: { thumbnail: string } | { thumbnail: string }[] | null }[] };
      const playlists: PlaylistSummary[] = ((data ?? []) as unknown as Row[]).map((r) => {
        const first = [...r.playlist_tracks].sort((a, b) => a.position - b.position)[0];
        return { id: r.id, name: r.name, description: r.description, trackCount: r.playlist_tracks.length, cover: one(first?.tracks)?.thumbnail || null };
      });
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
        .select("id,name,description,playlist_tracks(position,tracks(*))")
        .eq("id", id)
        .maybeSingle();
      check(error);
      if (!data) throw new Error("Playlist not found");
      type Row = { position: number; tracks: TrackRow | TrackRow[] | null };
      const rows = (data.playlist_tracks ?? []) as unknown as Row[];
      const tracks = rows
        .sort((a, b) => a.position - b.position)
        .map((r) => one(r.tracks))
        .filter((t): t is TrackRow => !!t)
        .map(toTrack);
      const detail: PlaylistDetail = { id: data.id, name: data.name, description: data.description, tracks };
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
      const { data, error } = await supabase.from("likes").select("created_at,tracks(*)").order("created_at", { ascending: false });
      check(error);
      const tracks = ((data ?? []) as unknown as { tracks: TrackRow | TrackRow[] | null }[])
        .map((r) => one(r.tracks))
        .filter((t): t is TrackRow => !!t)
        .map(toTrack);
      return { data: { tracks } };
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
      const tracks = ((data ?? []) as unknown as { tracks: TrackRow | TrackRow[] | null }[])
        .map((r) => one(r.tracks))
        .filter((t): t is TrackRow => !!t)
        .map(toTrack);
      return { data: { tracks } };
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