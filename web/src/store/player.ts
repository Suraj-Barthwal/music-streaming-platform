import { create } from "zustand";
import { api, BASE, Track } from "../api";
import { buffered } from "../prefetch";
import { useEngine } from "./engine";
import { getOfflineBlob } from "./offline";
import { canFade, useSettings } from "./settings";

/** A change of song, for the title banner. ms is how long the banner should take to cross the player. */
export interface Transition {
  id: number;
  from: Track | null;
  to: Track;
  ms: number;
}

type Repeat = "off" | "all" | "one";

interface PlayerState {
  queue: Track[];
  index: number;
  current: Track | null;
  playing: boolean;
  loading: boolean;
  progress: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: Repeat;
  error: string | null;
  transition: Transition | null;
  playQueue: (tracks: Track[], start?: number, fade?: number) => void;
  /** Play one song, then keep going with related songs (like YouTube autoplay). */
  playRadio: (track: Track) => void;
  stop: () => void;
  togglePlay: () => void;
  next: (auto?: boolean) => void;
  prev: () => void;
  seek: (seconds: number) => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
}

// Two audio elements: the active one plays, the other receives the next song during a crossfade.
const decks = [new Audio(), new Audio()];
decks.forEach((d) => { d.preload = "auto"; d.volume = 0.8; });
let audio = decks[0];
const other = (d: HTMLAudioElement) => (d === decks[0] ? decks[1] : decks[0]);

const SAFE_SECONDS = 15;

let loadToken = 0;
let planned: number | null = null; // queue index that plays next (fixed ahead of time so prefetch and shuffle agree)
let xfStarted = false;
let pendingFade = 0;
let readyFor = ""; // the song and the ones after it that the server has been told about
let transitionId = 0;
let radioMode = false; // the queue grows with related songs as it runs low
let extending = false;
let clickAt = 0; // when the current song was requested, for the [play] timing line
let retriedAt = 0;
let stallTimer = 0;
let retriedToken = 0; // loadToken value we already retried, so each song is retried only once

const objUrls = new Map<HTMLAudioElement, string>();
function setSrc(d: HTMLAudioElement, src: string, isObj: boolean) {
  const old = objUrls.get(d);
  d.src = src;
  if (isObj) objUrls.set(d, src);
  else objUrls.delete(d);
  if (old) URL.revokeObjectURL(old);
}
function clearDeck(d: HTMLAudioElement) {
  d.pause();
  d.removeAttribute("src");
  const old = objUrls.get(d);
  if (old) { URL.revokeObjectURL(old); objUrls.delete(d); }
  d.load();
}

let fadeJob: { from: HTMLAudioElement; to: HTMLAudioElement; timer: number } | null = null;
function endFade(master: number) {
  if (!fadeJob) return;
  clearInterval(fadeJob.timer);
  clearDeck(fadeJob.from);
  fadeJob.to.volume = master;
  fadeJob = null;
}
function startFade(from: HTMLAudioElement, to: HTMLAudioElement, ms: number, master: () => number) {
  const t0 = performance.now();
  const job = { from, to, timer: 0 };
  fadeJob = job;
  // setInterval, not requestAnimationFrame: rAF stops in background tabs and the fade would stall.
  job.timer = window.setInterval(() => {
    const t = Math.min(1, (performance.now() - t0) / ms);
    from.volume = master() * Math.cos((t * Math.PI) / 2);
    to.volume = master() * Math.sin((t * Math.PI) / 2);
    if (t >= 1) {
      clearInterval(job.timer);
      clearDeck(from);
      to.volume = master();
      fadeJob = null;
    }
  }, 50);
}

export const usePlayer = create<PlayerState>((set, get) => {
  function replan() {
    const { queue, index, shuffle, repeat } = get();
    if (!queue.length) { planned = null; return; }
    if (shuffle && queue.length > 1) {
      let n: number;
      do n = Math.floor(Math.random() * queue.length);
      while (n === index);
      planned = n;
      return;
    }
    const n = index + 1;
    planned = n < queue.length ? n : repeat === "all" ? 0 : null;
  }

  function announce(prev: Track | null, to: Track, ms: number) {
    if (!prev) return; // the very first song is not a transition
    set({ transition: { id: ++transitionId, from: prev, to, ms: Math.round(ms) } });
  }

  // Radio: when the queue is nearly used up, append YouTube's related songs for the current one.
  async function extend(seed: Track) {
    if (!radioMode || extending || get().queue.length - get().index > 3) return;
    extending = true;
    try {
      const { tracks } = await api<{ tracks: Track[] }>(`/radio/${seed.videoId}`);
      if (!radioMode) return;
      const have = new Set(get().queue.map((t) => t.videoId));
      const fresh = tracks.filter((t) => !have.has(t.videoId));
      if (fresh.length) {
        set({ queue: [...get().queue, ...fresh] });
        replan();
      }
    } catch {
      /* no radio right now: the queue simply ends */
    } finally {
      extending = false;
    }
  }

  function go(tracks: Track[], start: number, fade: number) {
    if (!tracks.length) return;
    set({ queue: tracks, index: start });
    void load(tracks[start], fade);
    if ("mediaSession" in navigator) {
      const t = tracks[start];
      navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, artwork: [{ src: t.thumbnail }] });
    }
  }

  async function load(track: Track, fade = 0) {
    clickAt = performance.now();
    const prev = get().current;
    const token = ++loadToken;
    const master = get().volume;
    endFade(master);
    const from = audio;
    const crossing = fade > 0 && canFade && !from.paused && !!from.src;
    clearDeck(other(audio)); // the idle deck must be silent before we reuse it
    xfStarted = false;
    replan();
    set({ current: track, loading: !crossing, error: null, progress: 0, duration: track.duration });
    void extend(track);
    if (!crossing) announce(prev, track, 2400);
    try {
      let src: string;
      let isObj = false;
      const local = await getOfflineBlob(track.videoId);
      if (token !== loadToken) return;
      if (local) {
        src = URL.createObjectURL(local);
        isObj = true;
      } else {
        const { url } = await api<{ url: string }>(`/stream/${track.videoId}/ticket`, { method: "POST" });
        if (token !== loadToken) return;
        src = `${BASE}${url}`;
      }
      const to = crossing ? other(from) : from;
      setSrc(to, src, isObj);
      if (crossing) {
        to.volume = 0;
        audio = to;
        await to.play();
        if (token !== loadToken) return;
        const ms = Math.min(fade, from.duration - from.currentTime - 0.2) * 1000;
        if (ms >= 500) {
          startFade(from, to, ms, () => get().volume);
          announce(prev, track, ms); // the banner crosses the player in exactly the fade time
        } else {
          clearDeck(from);
          to.volume = get().volume;
          announce(prev, track, 2400);
        }
      } else {
        to.volume = master;
        await to.play();
      }
      api("/library/history", { method: "POST", body: track }).catch(() => {});
    } catch (e) {
      if (token !== loadToken || (e as Error).name === "AbortError") return;
      if (crossing) clearDeck(from);
      set({ loading: false, playing: false, error: "Couldn't play this track. Try another one." });
    }
  }

  /** The stream link can expire (long pause) or the connection can drop. Get a fresh link once and carry on from the same second. */
  async function recover(d: HTMLAudioElement, resume = true): Promise<boolean> {
    const track = get().current;
    if (!track || (retriedToken === loadToken && performance.now() - retriedAt < 15000)) return false;
    retriedToken = loadToken; retriedAt = performance.now();
    const token = loadToken;
    const at = Math.max(d.currentTime, get().progress);
    set({ loading: true, error: null });
    try {
      let src: string;
      let isObj = false;
      const local = await getOfflineBlob(track.videoId);
      if (token !== loadToken) return true;
      if (local) {
        src = URL.createObjectURL(local);
        isObj = true;
      } else {
        const { url } = await api<{ url: string }>(`/stream/${track.videoId}/ticket`, { method: "POST" });
        if (token !== loadToken) return true;
        src = `${BASE}${url}`;
      }
      setSrc(d, src, isObj);
      if (at > 1) d.addEventListener("loadedmetadata", () => { d.currentTime = at; }, { once: true });
      if (resume) await d.play(); else set({ loading: false });
      return true;
    } catch (e) {
      return token !== loadToken || (e as Error).name === "AbortError";
    }
  }

  /** If the browser sits waiting (for example the old link was refused during a seek), try a fresh link after 6 seconds. */
  function armStall(d: HTMLAudioElement) {
    window.clearTimeout(stallTimer);
    stallTimer = window.setTimeout(() => {
      if (d !== audio || !d.src || !(d.seeking || get().loading)) return;
      if (retriedToken === loadToken && performance.now() - retriedAt < 15000) return;
      void recover(d, !d.paused).then((ok) => {
        if (!ok && d === audio) set({ loading: false, playing: false, error: "Playback failed. Try another track." });
      });
    }, 6000);
  }

  /** Once enough of this song is safely here, the server may finish it and get the next two ready. Not before: they would compete. */
  function prepareNext(d: HTMLAudioElement) {
    const { queue, current, shuffle, repeat } = get();
    if (d !== audio || !current || d.paused || !d.duration) return;
    let ahead = 0;
    for (let i = 0; i < d.buffered.length; i++) if (d.buffered.start(i) <= d.currentTime + 0.5) ahead = Math.max(ahead, d.buffered.end(i) - d.currentTime);
    if (ahead < SAFE_SECONDS && d.currentTime + ahead < d.duration - 1) return;
    const after = planned === null || shuffle ? null : planned + 1 < queue.length ? planned + 1 : repeat === "all" ? 0 : null;
    const next = [planned, after].flatMap((i) => (i !== null && queue[i] ? [queue[i].videoId] : [])).filter((id) => id !== current.videoId);
    const key = [loadToken, ...next].join();
    if (key === readyFor) return;
    readyFor = key;
    buffered(current.videoId, next);
  }

  function tick(d: HTMLAudioElement) {
    if (!d.duration || !Number.isFinite(d.duration)) return;
    const { repeat } = get();
    prepareNext(d);
    const xf = canFade ? useSettings.getState().crossfade : 0;
    const left = d.duration - d.currentTime;
    if (xf > 0 && !xfStarted && repeat !== "one" && planned !== null && !d.paused && left <= xf && left >= 1.2) {
      xfStarted = true;
      pendingFade = left;
      get().next(true);
    }
  }

  decks.forEach((d) => {
    d.addEventListener("playing", () => {
      if (d !== audio) return;
      if (clickAt) {
        const ms = Math.round(performance.now() - clickAt);
        console.info(`[play] first sound ${ms} ms after the request`);
        useEngine.setState({ lastStart: ms });
        clickAt = 0;
      }
      window.clearTimeout(stallTimer); set({ playing: true, loading: false });
    });
    d.addEventListener("pause", () => d === audio && set({ playing: false }));
    d.addEventListener("waiting", () => { if (d === audio) { set({ loading: true }); armStall(d); } });
    d.addEventListener("seeking", () => { if (d === audio) armStall(d); });
    d.addEventListener("seeked", () => window.clearTimeout(stallTimer));
    d.addEventListener("canplay", () => window.clearTimeout(stallTimer));
    d.addEventListener("progress", () => prepareNext(d));
    d.addEventListener("timeupdate", () => {
      if (d !== audio) return;
      set({ progress: d.currentTime });
      tick(d);
    });
    d.addEventListener("durationchange", () => d === audio && Number.isFinite(d.duration) && set({ duration: d.duration }));
    d.addEventListener("ended", () => d === audio && get().next(true));
    d.addEventListener("error", () => {
      if (d !== audio || !d.src) return;
      void recover(d).then((ok) => {
        if (!ok && d === audio) set({ loading: false, playing: false, error: "Playback failed. Try another track." });
      });
    });
  });

  if ("mediaSession" in navigator) {
    navigator.mediaSession.setActionHandler("play", () => get().togglePlay());
    navigator.mediaSession.setActionHandler("pause", () => get().togglePlay());
    navigator.mediaSession.setActionHandler("nexttrack", () => get().next());
    navigator.mediaSession.setActionHandler("previoustrack", () => get().prev());
  }

  return {
    queue: [],
    index: -1,
    current: null,
    playing: false,
    loading: false,
    progress: 0,
    duration: 0,
    volume: 0.8,
    muted: false,
    shuffle: false,
    repeat: "off",
    error: null,
    transition: null,

    playQueue: (tracks, start = 0, fade = 0) => {
      radioMode = false;
      go(tracks, start, fade);
    },
    playRadio: (track) => {
      radioMode = true;
      go([track], 0, 0);
    },
    stop: () => {
      loadToken++;
      radioMode = false;
      endFade(get().volume);
      decks.forEach(clearDeck);
      audio = decks[0];
      planned = null;
      set({ queue: [], index: -1, current: null, playing: false, loading: false, progress: 0, duration: 0, error: null });
    },
    togglePlay: () => {
      if (!get().current) return;
      if (audio.paused) void audio.play().catch(() => {});
      else audio.pause();
    },
    next: (auto = false) => {
      const { queue, repeat } = get();
      if (!queue.length) return;
      if (auto && repeat === "one") {
        audio.currentTime = 0;
        void audio.play();
        return;
      }
      const fade = auto ? pendingFade : 0; // only songs that end on their own fade; a skip cuts straight over
      pendingFade = 0;
      let n = planned;
      if (n === null) {
        if (auto) return set({ playing: false });
        n = 0;
      }
      go(queue, n, fade);
    },
    prev: () => {
      const { queue, index } = get();
      if (audio.currentTime > 3 || index <= 0) {
        audio.currentTime = 0;
        return;
      }
      go(queue, index - 1, 0);
    },
    seek: (s) => {
      audio.currentTime = s;
      set({ progress: s });
    },
    setVolume: (v) => {
      decks.forEach((d) => { d.muted = false; });
      if (!fadeJob) audio.volume = v;
      set({ volume: v, muted: false });
    },
    toggleMute: () => {
      const m = !audio.muted;
      decks.forEach((d) => { d.muted = m; });
      set({ muted: m });
    },
    toggleShuffle: () => {
      set((s) => ({ shuffle: !s.shuffle }));
      replan();
    },
    cycleRepeat: () => {
      set((s) => ({ repeat: s.repeat === "off" ? "all" : s.repeat === "all" ? "one" : "off" }));
      replan();
    },
  };
});
