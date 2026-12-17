import { create } from "zustand";

const XF = "hs-crossfade";
const BN = "hs-banner";
const readCrossfade = () => {
  try {
    const n = Number(localStorage.getItem(XF));
    return Number.isFinite(n) ? Math.min(12, Math.max(0, n)) : 0;
  } catch {
    return 0;
  }
};
const readBanner = () => {
  try {
    return localStorage.getItem(BN) !== "0";
  } catch {
    return true;
  }
};
const save = (k: string, v: string) => {
  try { localStorage.setItem(k, v); } catch { /* storage unavailable */ }
};

/** iPhones and iPads ignore volume changes on audio elements, so a fade can't work there. */
export const canFade = (() => {
  const a = new Audio();
  a.volume = 0.5;
  return a.volume === 0.5;
})();

interface SettingsState {
  crossfade: number;
  setCrossfade: (n: number) => void;
  banner: boolean;
  setBanner: (on: boolean) => void;
}

export const useSettings = create<SettingsState>((set) => ({
  crossfade: readCrossfade(),
  setCrossfade: (n) => { save(XF, String(n)); set({ crossfade: n }); },
  banner: readBanner(),
  setBanner: (on) => { save(BN, on ? "1" : "0"); set({ banner: on }); },
}));
