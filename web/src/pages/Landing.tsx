import { KeyboardEvent, MouseEvent, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { Logo } from "../components/icons";
import { useAuth } from "../store/auth";
import { AuthForm } from "./Auth";
import "../landing.css";

const LENGTH = 214; // seconds, for the sample track
const BARS = Array.from({ length: 72 }, (_, i) => Math.round((0.22 + 0.78 * Math.abs(Math.sin(i * 0.37) * Math.cos(i * 0.11 + 1))) * 100));
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const FACTS = [
  { title: "Jump to any point", body: "Seek anywhere in a song, from the first second. No waiting for the rest to load." },
  { title: "Keep what you like", body: "Like songs, build playlists, and pick up where you left off in recently played." },
  { title: "Keyboard friendly", body: "Space plays and pauses. Shift with the arrow keys and your media keys do the rest." },
];

export function LandingPage() {
  const user = useAuth((s) => s.user);
  const [pos, setPos] = useState(0.38);
  if (user) return <Navigate to="/" replace />;

  const seek = (e: MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setPos(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)));
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight") setPos((p) => Math.min(1, p + 0.05));
    if (e.key === "ArrowLeft") setPos((p) => Math.max(0, p - 0.05));
  };

  return (
    <div className="land">
      <header className="land-top">
        <div className="brand"><Logo /> HarmonyStream</div>
        <Link to="/login" className="land-login">Log in</Link>
      </header>

      <main>
        <div className="hero">
          <div className="hero-copy">
            <h1>Search a song. Press play.</h1>
            <p className="lede">HarmonyStream finds it and streams it right away. Your likes, playlists and history are there next time you open it.</p>
            <AuthForm variant="embedded" initialMode="register" />
          </div>

          <div className="deck">
            <div className="deck-head">
              <div className="deck-art" aria-hidden="true"><Logo /></div>
              <div>
                <div className="deck-title">Night Drive</div>
                <div className="deck-sub">Sample track</div>
              </div>
            </div>
            <div
              className="wave"
              role="slider"
              tabIndex={0}
              aria-label="Seek in sample track"
              aria-valuemin={0}
              aria-valuemax={LENGTH}
              aria-valuenow={Math.round(pos * LENGTH)}
              aria-valuetext={`${fmt(pos * LENGTH)} of ${fmt(LENGTH)}`}
              onClick={seek}
              onKeyDown={onKey}
            >
              {BARS.map((h, i) => (
                <span key={i} className={i / BARS.length < pos ? "bar played" : "bar"} style={{ height: `${h}%`, ["--i" as string]: i }} />
              ))}
            </div>
            <div className="deck-time"><span>{fmt(pos * LENGTH)}</span><span>{fmt(LENGTH)}</span></div>
            <p className="deck-hint">Click along the waveform to try seeking.</p>
          </div>
        </div>

        <div className="facts">
          {FACTS.map((f) => (
            <div key={f.title}>
              <h2>{f.title}</h2>
              <p>{f.body}</p>
            </div>
          ))}
        </div>
      </main>

      <footer className="land-foot">For personal and educational use. Respect the terms of any content provider you connect.</footer>
    </div>
  );
}
