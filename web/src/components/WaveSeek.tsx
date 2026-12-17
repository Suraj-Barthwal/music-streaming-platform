import { KeyboardEvent, PointerEvent, useMemo, useRef, useState } from "react";
import { fmtTime } from "../api";
import "./wave-seek.css";

const N = 96;

/** A stable, track-specific bar shape. It is decorative: derived from the video id, not from the audio. */
function shape(seed: string): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  let a = h >>> 0;
  const rand = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const raw = Array.from({ length: N }, () => 0.2 + 0.8 * rand());
  return raw.map((v, i) => {
    const s = 0.5 * v + 0.25 * ((raw[i - 1] ?? v) + (raw[i + 1] ?? v));
    const env = 0.6 + 0.4 * Math.sin((Math.PI * (i + 0.5)) / N);
    return Math.round(Math.max(0.16, Math.min(1, s * 1.3 * env)) * 100);
  });
}

interface Props {
  seed: string;
  progress: number;
  duration: number;
  disabled?: boolean;
  onSeek: (seconds: number) => void;
}

export function WaveSeek({ seed, progress, duration, disabled, onSeek }: Props) {
  const bars = useMemo(() => shape(seed || "idle"), [seed]);
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const frac = drag ?? (duration ? Math.min(1, progress / duration) : 0);

  const at = (e: PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled || !duration) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag(at(e));
  };
  const move = (e: PointerEvent) => drag !== null && setDrag(at(e));
  const up = (e: PointerEvent) => {
    if (drag === null) return;
    onSeek(at(e) * duration);
    setDrag(null);
  };
  const key = (e: KeyboardEvent) => {
    if (disabled || !duration) return;
    const to = e.key === "ArrowRight" ? progress + 5 : e.key === "ArrowLeft" ? progress - 5 : e.key === "Home" ? 0 : e.key === "End" ? duration : null;
    if (to === null) return;
    e.preventDefault();
    onSeek(Math.min(duration, Math.max(0, to)));
  };

  return (
    <div
      ref={ref}
      className={`wave-seek${disabled ? " off" : ""}`}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label="Seek"
      aria-disabled={disabled}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(frac * duration)}
      aria-valuetext={`${fmtTime(frac * duration)} of ${fmtTime(duration)}`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => setDrag(null)}
      onKeyDown={key}
    >
      {bars.map((h, i) => (
        <span key={i} className={i + 0.5 <= frac * N ? "wb played" : "wb"} style={{ height: `${h}%` }} />
      ))}
    </div>
  );
}
