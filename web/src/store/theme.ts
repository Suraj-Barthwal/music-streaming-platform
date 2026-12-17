import { create } from "zustand";
import "@fontsource/road-rage/400.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/700.css";

export const THEMES = [
  { id: "default", name: "Default", blurb: "Clean and dark with mint green.", swatch: { bg: "#0b0c0e", panel: "#1c1f25", accent: "#2ee6a6" } },
  { id: "grunge", name: "Grunge", blurb: "Film grain, rough type, square edges and a spinning vinyl.", swatch: { bg: "#0d0c0b", panel: "#2a2725", accent: "#ff5a36" } },
  { id: "graphite", name: "Graphite", blurb: "Matte black and grey with a quiet steel-blue accent.", swatch: { bg: "#0f1012", panel: "#2c2d32", accent: "#8aa4c4" } },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];
const KEY = "harmonystream-theme";

const read = (): ThemeId => {
  try {
    const v = localStorage.getItem(KEY);
    return THEMES.some((t) => t.id === v) ? (v as ThemeId) : "default";
  } catch {
    return "default";
  }
};
const apply = (id: ThemeId) => {
  document.documentElement.dataset.theme = id;
};

export const useTheme = create<{ theme: ThemeId; setTheme: (id: ThemeId) => void }>((set) => ({
  theme: read(),
  setTheme: (id) => {
    try {
      localStorage.setItem(KEY, id);
    } catch {
      /* private mode: still apply for this session */
    }
    apply(id);
    set({ theme: id });
  },
}));

apply(useTheme.getState().theme);