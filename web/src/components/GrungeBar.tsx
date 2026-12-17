import { usePlayer } from "../store/player";
import { Next, Pause, Play, Prev } from "./icons";
import "./grunge-bar.css";

/** Compact square player for the Grunge theme on narrow windows. CSS hides it on wide ones. */
export function GrungeBar() {
  const p = usePlayer();
  const t = p.current;
  if (!t) return null;
  const frac = p.duration > 0 ? Math.min(1, p.progress / p.duration) : 0;

  return (
    <div className="gbar" role="region" aria-label="Player">
      <div className="gbar-line" aria-hidden="true"><i style={{ width: `${frac * 100}%` }} /></div>
      <img className="gbar-art" src={t.thumbnail} alt="" />
      <div className="gbar-meta">
        <div className="gbar-title">{t.title}</div>
        <div className="gbar-artist">{p.error ?? t.artist}</div>
      </div>
      <div className="gbar-ctl">
        <button className="icon-btn" aria-label="Previous" onClick={p.prev}><Prev /></button>
        <button className="gbar-play" aria-label={p.playing ? "Pause" : "Play"} onClick={p.togglePlay}>
          {p.loading ? <span className="spinner" /> : p.playing ? <Pause /> : <Play />}
        </button>
        <button className="icon-btn" aria-label="Next" onClick={() => p.next()}><Next /></button>
      </div>
    </div>
  );
}