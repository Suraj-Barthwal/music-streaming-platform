import { useEffect, useState } from "react";
import { fmtTime, Track } from "../api";
import { useDeck } from "../store/deck";
import { useLibrary } from "../store/library";
import { usePlayer } from "../store/player";
import { DownloadButton } from "./DownloadButton";
import { Heart, HeartFill, Mute, Next, Pause, Play, Prev, Repeat, Repeat1, Shuffle, Volume } from "./icons";
import { AddMenu } from "./TrackList";
import { WaveSeek } from "./WaveSeek";
import "./deck.css";

// Medium windows (901px to 1150px): the turntable folds itself into the thin strip.
const MEDIUM = "(min-width: 901px) and (max-width: 1150px)";

type Phase = "idle" | "eject" | "load";

function Disc({ track }: { track: Track }) {
  return (
    <div className="deck-disc-wrap">
      <div className="deck-disc">
        <img className="deck-label-img" src={track.thumbnail} alt="" />
        <i className="deck-hole" />
      </div>
    </div>
  );
}

/** Retro turntable player for the Grunge theme. */
export function Deck() {
  const p = usePlayer();
  const { liked, toggleLike } = useLibrary();
  const savedCollapsed = useDeck((s) => s.collapsed);
  const toggleSaved = useDeck((s) => s.toggle);
  // On medium windows the strip is the default; the arrow still opens the full deck
  // until the window changes size again. On wide windows the saved choice applies.
  const [medium, setMedium] = useState(() => window.matchMedia(MEDIUM).matches);
  const [peek, setPeek] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(MEDIUM);
    const on = () => { setMedium(mq.matches); setPeek(false); };
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const collapsed = medium ? !peek : savedCollapsed;
  const toggleCollapsed = medium ? () => setPeek((v) => !v) : toggleSaved;
  const t = p.current;
  const isLiked = !!t && liked.has(t.videoId);

  // The record on the platter lags behind the current song so the swap can be animated.
  const [shown, setShown] = useState<Track | null>(t);
  const [phase, setPhase] = useState<Phase>("idle");
  const id = t?.videoId;

  useEffect(() => {
    const timers: number[] = [];
    if (!t) {
      setShown(null);
      setPhase("idle");
    } else if (shown?.videoId !== t.videoId) {
      const loadIn = (next: Track) => {
        setShown(next);
        setPhase("load");
        timers.push(window.setTimeout(() => setPhase("idle"), 950));
      };
      if (shown) {
        setPhase("eject");
        timers.push(window.setTimeout(() => loadIn(t), 750));
      } else {
        loadIn(t);
      }
    }
    return () => timers.forEach((x) => window.clearTimeout(x));
  }, [id]);

  const frac = p.duration > 0 ? Math.min(1, p.progress / p.duration) : 0;
  const lowered = !!shown && p.playing && phase !== "eject";
  const arm = lowered ? 20 + 8 * frac : 0;
  const cls = `deck panel ${p.playing ? "playing" : ""} ${collapsed ? "collapsed" : ""}`;

  if (collapsed) {
    return (
      <aside className={cls} data-phase={phase} aria-label="Turntable">
        <button className="icon-btn" aria-label="Expand player" onClick={toggleCollapsed}>&lsaquo;</button>
        <div className="deck-mini">
          <div className="deck-slide">{shown && <Disc track={shown} />}</div>
        </div>
        {t && (
          <>
            <button className="icon-btn deck-prev-mini" aria-label="Previous" onClick={p.prev}><Prev /></button>
            <button className="deck-play small" aria-label={p.playing ? "Pause" : "Play"} onClick={p.togglePlay}>
              {p.loading ? <span className="spinner" /> : p.playing ? <Pause /> : <Play />}
            </button>
            <button className="icon-btn" aria-label="Next" onClick={() => p.next()}><Next /></button>
          </>
        )}
      </aside>
    );
  }

  return (
    <aside className={cls} data-phase={phase} aria-label="Turntable">
      <div className="deck-head">
        <span className="deck-label"><i className="deck-led" />{p.playing ? "Now spinning" : t ? "Paused" : "Idle"}</span>
        <button className="icon-btn" aria-label="Collapse player" onClick={toggleCollapsed}>&rsaquo;</button>
      </div>

      <div className="deck-stage">
        <div className="deck-platter" />
        <div className="deck-slide">{shown && <Disc track={shown} />}</div>
        <span className="deck-spindle" />
        <i className="deck-arm-base" />
        <div className="deck-arm" style={{ ["--arm" as string]: `${arm}deg` }} />
        <span className="deck-speeds"><b className={p.playing ? "lit" : ""}>33</b><b>45</b></span>
        <span className="deck-model">HS-1200</span>
      </div>

      <div className="deck-info">
        <div className="deck-title">{shown ? shown.title : "Nothing spinning"}</div>
        <div className="deck-artist">{shown ? (p.error ?? shown.artist) : "Pick a song to drop the needle."}</div>
      </div>

      {t && (
        <>
          <div className="deck-seek">
            <span>{fmtTime(p.progress)}</span>
            <WaveSeek seed={t.videoId} progress={p.progress} duration={p.duration} disabled={false} onSeek={p.seek} />
            <span>{fmtTime(p.duration)}</span>
          </div>

          <div className="deck-controls">
            <button className={`icon-btn opt ${p.shuffle ? "on" : ""}`} aria-pressed={p.shuffle} aria-label="Shuffle" onClick={p.toggleShuffle}><Shuffle /></button>
            <button className="icon-btn" aria-label="Previous" onClick={p.prev}><Prev /></button>
            <button className="deck-play" aria-label={p.playing ? "Pause" : "Play"} onClick={p.togglePlay}>
              {p.loading ? <span className="spinner" /> : p.playing ? <Pause /> : <Play />}
            </button>
            <button className="icon-btn" aria-label="Next" onClick={() => p.next()}><Next /></button>
            <button className={`icon-btn opt ${p.repeat !== "off" ? "on" : ""}`} aria-label={`Repeat: ${p.repeat}`} onClick={p.cycleRepeat}>
              {p.repeat === "one" ? <Repeat1 /> : <Repeat />}
            </button>
          </div>

          <div className="deck-extras">
            <button className={`icon-btn like ${isLiked ? "on" : ""}`} aria-pressed={isLiked} aria-label={isLiked ? "Unlike" : "Like"} onClick={() => void toggleLike(t)}>
              {isLiked ? <HeartFill /> : <Heart />}
            </button>
            <AddMenu track={t} />
            <DownloadButton track={t} />
            <div className="player-vol deck-vol">
              <button className="icon-btn" aria-label={p.muted ? "Unmute" : "Mute"} onClick={p.toggleMute}>{p.muted || p.volume === 0 ? <Mute /> : <Volume />}</button>
              <input
                type="range"
                aria-label="Volume"
                min={0}
                max={1}
                step={0.01}
                value={p.muted ? 0 : p.volume}
                onChange={(e) => p.setVolume(Number(e.target.value))}
                style={{ ["--fill" as string]: `${(p.muted ? 0 : p.volume) * 100}%` }}
              />
            </div>
          </div>
        </>
      )}
    </aside>
  );
}