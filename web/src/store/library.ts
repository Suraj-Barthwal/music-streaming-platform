import { create } from "zustand";
import { api, PlaylistSummary, Track } from "../api";

interface Toast {
  id: number;
  text: string;
}
interface LibraryState {
  playlists: PlaylistSummary[];
  liked: Set<string>;
  toasts: Toast[];
  load: () => Promise<void>;
  reset: () => void;
  toggleLike: (t: Track) => Promise<void>;
  createPlaylist: (name: string) => Promise<PlaylistSummary>;
  addToPlaylist: (playlistId: number, t: Track) => Promise<void>;
  toast: (text: string) => void;
}

let toastId = 0;

export const useLibrary = create<LibraryState>((set, get) => ({
  playlists: [],
  liked: new Set(),
  toasts: [],
  load: async () => {
    const [p, l] = await Promise.all([
      api<{ playlists: PlaylistSummary[] }>("/playlists"),
      api<{ tracks: Track[] }>("/library/likes"),
    ]);
    set({ playlists: p.playlists, liked: new Set(l.tracks.map((t) => t.videoId)) });
  },
  reset: () => set({ playlists: [], liked: new Set() }),
  toast: (text) => {
    const id = ++toastId;
    set((s) => ({ toasts: [...s.toasts, { id, text }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 3000);
  },
  toggleLike: async (t) => {
    const liked = new Set(get().liked);
    const was = liked.has(t.videoId);
    was ? liked.delete(t.videoId) : liked.add(t.videoId);
    set({ liked }); // optimistic
    try {
      await api(`/library/likes/${t.videoId}`, { method: was ? "DELETE" : "PUT", body: was ? undefined : t });
      get().toast(was ? "Removed from Liked Songs" : "Added to Liked Songs");
    } catch (e) { console.error("LIKE FAILED", e);
      const back = new Set(get().liked);
      was ? back.add(t.videoId) : back.delete(t.videoId);
      set({ liked: back });
      get().toast("Couldn't update Liked Songs");
    }
  },
  createPlaylist: async (name) => {
    const p = await api<PlaylistSummary>("/playlists", { method: "POST", body: { name } });
    set((s) => ({ playlists: [p, ...s.playlists] }));
    return p;
  },
  addToPlaylist: async (playlistId, t) => {
    const r = await api<{ added: boolean }>(`/playlists/${playlistId}/tracks`, { method: "POST", body: t });
    const name = get().playlists.find((p) => p.id === playlistId)?.name ?? "playlist";
    get().toast(r.added ? `Added to ${name}` : `Already in ${name}`);
    if (r.added) await get().load();
  },
}));
