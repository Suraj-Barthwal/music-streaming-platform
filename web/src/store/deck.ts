import { create } from "zustand";

const KEY = "harmonystream-deck";
const read = () => {
  try {
    return localStorage.getItem(KEY) === "collapsed";
  } catch {
    return false;
  }
};

export const useDeck = create<{ collapsed: boolean; toggle: () => void }>((set, get) => ({
  collapsed: read(),
  toggle: () => {
    const collapsed = !get().collapsed;
    try {
      localStorage.setItem(KEY, collapsed ? "collapsed" : "open");
    } catch {
      /* still works for this session */
    }
    set({ collapsed });
  },
}));