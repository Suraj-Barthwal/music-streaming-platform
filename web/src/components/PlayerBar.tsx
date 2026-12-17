import { useEffect, useRef, useState } from "react";
import { fmtTime } from "../api";
import { useLibrary } from "../store/library";
import { usePlayer } from "../store/player";
import { useTheme } from "../store/theme";
import { Deck } from "./Deck";
import { GrungeBar } from "./GrungeBar";
import { TransitionBanner } from "./TransitionBanner";
import { WaveSeek } from "./WaveSeek";
import { AddMenu } from "./TrackList";
import { DownloadButton } from "./DownloadButton";
import "./island.css";
import { Heart, HeartFill, Mute, Next, Pause, Play, Prev, Repeat, Repeat1, Shuffle, Volume } from "./icons";

export function PlayerBar() {
  const p = usePlayer();
  const { liked, toggleLike } = useLibrary();
  const theme = useTheme((s) => s.theme);
  const t = p.current;
  const isLiked = !!t && liked.has(t.videoId);
  const [info, setInfo] = useState(false);
  const infoRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!info) return;
    const close = (e: MouseEvent) => !infoRef.current?.contains(e.target as Node) && setInfo(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setInfo(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [info]);

  // Nothing playing: no player at all. It pops up when a song is picked.
  if (!t) return theme === "grunge" ? <Deck /> : null;

  // Grunge has no glass bar: turntable on wide windows, square compact bar on narrow ones.
  if (theme === "grunge") return <><Deck /><GrungeBar /></>;

  return (
    <>
    <footer className="player" aria-label="Player">
      <TransitionBanner />
      <div className="player-now">
        {t ? (
          <>
            <div className="player-info" ref={infoRef}>
              <button className="player-art-btn" aria-label="Song details" aria-expanded={info} onClick={() => setInfo((o) => !o)}>
                <img src={t.thumbnail} alt="" className="player-art" />
              </button>
              {info && (
                <div className="player-pop" role="dialog" aria-label="Song details">
                  <img src={t.thumbnail} alt="" className="player-pop-art" />
                  <div className="pop-title">{t.title}</div>
                  <div className="pop-artist">{p.error ?? t.artist}</div>
                </div>
              )}
            </div>
            <button className={`icon-btn like ${isLiked ? "on" : ""}`} aria-pressed={isLiked} aria-label={isLiked ? "Unlike" : "Like"} onClick={() => void toggleLike(t)}>
              {isLiked ? <HeartFill /> : <Heart />}
            </button>
            <AddMenu track={t} />
            <DownloadButton track={t} />
          </>
        ) : (
          <span className="track-artist">Pick something to play</span>
        )}
      </div>

      <div className="player-center">
        <div className="controls">
          <button className={`icon-btn opt ${p.shuffle ? "on" : ""}`} aria-pressed={p.shuffle} aria-label="Shuffle" onClick={p.toggleShuffle}><Shuffle /></button>
          <button className="icon-btn" aria-label="Previous" onClick={p.prev} disabled={!t}><Prev /></button>
          <button className="play-btn" aria-label={p.playing ? "Pause" : "Play"} onClick={p.togglePlay} disabled={!t}>
            {p.loading ? <span className="spinner" /> : p.playing ? <Pause /> : <Play />}
          </button>
          <button className="icon-btn" aria-label="Next" onClick={() => p.next()} disabled={!t}><Next /></button>
          <button className={`icon-btn opt ${p.repeat !== "off" ? "on" : ""}`} aria-label={`Repeat: ${p.repeat}`} onClick={p.cycleRepeat}>
            {p.repeat === "one" ? <Repeat1 /> : <Repeat />}
          </button>
        </div>
        <div className="seek">
          <span>{fmtTime(p.progress)}</span>
          <WaveSeek seed={t?.videoId ?? ""} progress={p.progress} duration={p.duration} disabled={!t} onSeek={p.seek} />
          <span>{fmtTime(p.duration)}</span>
        </div>
      </div>

      <div className="player-vol">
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
    </footer>
    
    </>
  );
}
