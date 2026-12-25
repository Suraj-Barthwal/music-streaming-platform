import { useStore } from "zustand";
import { api, Track } from "../api";
import { desktop } from "../lib/desktop";
import { importRepo } from "../lib/libraryApi";
import { fileNameFor, namesSeen } from "../lib/spotify/exportReader";
import { createImporter, ImportJob, ImportState } from "../lib/spotify/importer";
import { useAuth } from "./auth";
import { useLibrary } from "./library";

let dbp: Promise<IDBDatabase> | null = null;
const open = () =>
  (dbp ??= new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open("harmonystream-import", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("jobs");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
const jobs = async <T,>(mode: IDBTransactionMode, ask: (s: IDBObjectStore) => IDBRequest) => {
  const tx = (await open()).transaction("jobs", mode);
  const r = ask(tx.objectStore("jobs"));
  return new Promise<T>((res, rej) => {
    tx.oncomplete = () => res(r.result as T);
    tx.onerror = tx.onabort = () => rej(tx.error);
  });
};

export const importer = createImporter({
  repo: importRepo,
  find: async (q) => (await api<{ tracks: Track[] }>(`/match?q=${encodeURIComponent(q)}`, { raw: true })).tracks,
  storage: {
    load: async (user) => (await jobs<ImportJob | undefined>("readonly", (s) => s.get(user))) ?? null,
    save: async (user, job) => void (await jobs("readwrite", (s) => (job ? s.put(job, user) : s.delete(user)))),
  },
  refresh: () => void useLibrary.getState().load().catch(() => {}),
  toast: (text) => useLibrary.getState().toast(text),
  alone: (user, work) => ("locks" in navigator ? navigator.locks.request(`hs-import-${user}`, { ifAvailable: true }, (lock) => (lock ? work() : Promise.resolve(false as const))) : work()),
});

export const useImporter = <T,>(pick: (s: ImportState) => T) => useStore(importer.store, pick);

// An import carries on wherever the user is in the app, and belongs to whoever is logged in.
const follow = () => void importer.setUser(useAuth.getState().user?.id ?? null);
useAuth.subscribe(follow);
follow();

/** Exportify in its own window (Windows app only). */
export async function connectSpotify() {
  importer.store.setState({ problem: null });
  try {
    const r = await desktop!.connectSpotify();
    if (r) await importer.open(r.bytes, r.row ? `${fileNameFor(r.row)}.csv` : "playlist.csv", namesSeen(r.cells, r.progress));
  } catch {
    importer.store.setState({ problem: "The Spotify window stopped working. Try again, or use your browser." });
  }
}
