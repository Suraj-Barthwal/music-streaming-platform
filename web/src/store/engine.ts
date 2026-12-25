import { create } from "zustand";
import { api } from "../api";

/** The part that finds songs on YouTube (yt-dlp), as the music server reports it. */
export interface EngineStatus {
  version: string | null;
  auto: boolean;
  update: { phase: "idle" | "checking" | "downloading" | "done" | "failed"; message: string };
}
interface EngineState {
  status: EngineStatus | null;
  /** How long the last song took from click to sound, in milliseconds. */
  lastStart: number | null;
  load: () => Promise<void>;
  setAuto: (on: boolean) => Promise<void>;
  update: () => Promise<void>;
}

export const useEngine = create<EngineState>((set) => {
  const ask = async (path: string, init?: { method: string; body?: unknown }) => set({ status: await api<EngineStatus>(path, init) });
  return {
    status: null,
    lastStart: null,
    load: () => ask("/engine").catch(() => {}),
    setAuto: (on) => ask("/engine/auto", { method: "PUT", body: { on } }).catch(() => {}),
    update: () => ask("/engine/update", { method: "POST" }).catch(() => {}),
  };
});
