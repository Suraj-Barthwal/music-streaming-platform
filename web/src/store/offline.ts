import { create } from "zustand";
import { api, BASE, Track } from "../api";
import { useLibrary } from "./library";

export interface OfflineItem {
  track: Track;
  size: number;
  savedAt: number;
}

let dbp: Promise<IDBDatabase> | null = null;
const open = () =>
  (dbp ??= new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open("harmonystream-offline", 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("meta", { keyPath: "track.videoId" });
      r.result.createObjectStore("audio");
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
const req = <T,>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const done = (t: IDBTransaction) => new Promise<void>((res, rej) => { t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error); });

/** Set once the list of downloads has been read. From then on, a song that is not in it costs no time to rule out. */
let listed = false;

export async function getOfflineBlob(id: string): Promise<Blob | undefined> {
  if (listed && !useOffline.getState().ids.has(id)) return undefined;
  try {
    return await req((await open()).transaction("audio").objectStore("audio").get(id));
  } catch {
    return undefined;
  }
}

interface OfflineState {
  items: OfflineItem[];
  ids: Set<string>;
  progress: Record<string, number>;
  load: () => Promise<void>;
  download: (t: Track) => Promise<boolean>;
  downloadMany: (ts: Track[]) => Promise<void>;
  remove: (id: string) => Promise<void>;
  clear: () => Promise<void>;
}

const toast = (m: string) => useLibrary.getState().toast(m);

export const useOffline = create<OfflineState>((set, get) => ({
  items: [],
  ids: new Set(),
  progress: {},

  load: async () => {
    try {
      const items = (await req((await open()).transaction("meta").objectStore("meta").getAll())) as OfflineItem[];
      items.sort((a, b) => b.savedAt - a.savedAt);
      set({ items, ids: new Set(items.map((i) => i.track.videoId)) });
      listed = true;
    } catch { /* storage unavailable (private mode): offline features stay empty */ }
  },

  download: async (t) => {
    const id = t.videoId;
    if (get().ids.has(id) || id in get().progress) return true;
    set((s) => ({ progress: { ...s.progress, [id]: 0 } }));
    try {
      const { url } = await api<{ url: string }>(`/stream/${id}/ticket`, { method: "POST", body: { download: true } });
      const res = await fetch(`${BASE}${url}`);
      if (!res.ok || !res.body) throw new Error("download failed");
      const total = Number(res.headers.get("content-length")) || 0;
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let got = 0;
      for (;;) {
        const { done: end, value } = await reader.read();
        if (end) break;
        chunks.push(value);
        got += value.length;
        if (total) set((s) => ({ progress: { ...s.progress, [id]: got / total } }));
      }
      if (total && got !== total) throw new Error("download was cut short");
      const blob = new Blob(chunks as BlobPart[], { type: res.headers.get("content-type") ?? "audio/mp4" });
      const item: OfflineItem = { track: t, size: blob.size, savedAt: Date.now() };
      const tx = (await open()).transaction(["meta", "audio"], "readwrite");
      tx.objectStore("audio").put(blob, id);
      tx.objectStore("meta").put(item);
      await done(tx);
      void navigator.storage?.persist?.();
      set((s) => ({ items: [item, ...s.items], ids: new Set(s.ids).add(id) }));
      return true;
    } catch (e) {
      toast((e as DOMException).name === "QuotaExceededError" ? "Not enough storage space on this device" : `Couldn't download “${t.title}”`);
      return false;
    } finally {
      set((s) => { const p = { ...s.progress }; delete p[id]; return { progress: p }; });
    }
  },

  downloadMany: async (ts) => {
    const todo = ts.filter((t) => !get().ids.has(t.videoId));
    if (!todo.length) return toast("Already downloaded");
    toast(`Downloading ${todo.length} ${todo.length === 1 ? "song" : "songs"}`);
    let ok = 0;
    for (const t of todo) if (await get().download(t)) ok++;
    toast(ok === todo.length ? `Downloaded ${ok} ${ok === 1 ? "song" : "songs"}` : `Downloaded ${ok} of ${todo.length} songs`);
  },

  remove: async (id) => {
    const tx = (await open()).transaction(["meta", "audio"], "readwrite");
    tx.objectStore("audio").delete(id);
    tx.objectStore("meta").delete(id);
    await done(tx);
    set((s) => { const ids = new Set(s.ids); ids.delete(id); return { ids, items: s.items.filter((i) => i.track.videoId !== id) }; });
    toast("Removed download");
  },

  clear: async () => {
    const tx = (await open()).transaction(["meta", "audio"], "readwrite");
    tx.objectStore("audio").clear();
    tx.objectStore("meta").clear();
    await done(tx);
    set({ items: [], ids: new Set() });
  },
}));

void useOffline.getState().load();
