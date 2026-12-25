import { useEffect, useRef, useState } from "react";
import { Navigate } from "react-router-dom";
import { Logo } from "../components/icons";
import { Toasts } from "../components/Toasts";
import type { Setup } from "../lib/account";
import { saveProfile, useAuth } from "../store/auth";
import { InterestsView } from "./Interests";
import { SpotifyView } from "./Spotify";
import "./setup.css";

/** Interests, then Spotify, then Home. The step is kept with the account, so it carries on where it stopped and never returns. */
export function SetupPage() {
  const user = useAuth((s) => s.user);
  const ready = useAuth((s) => s.ready);
  const [back, setBack] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const step = user?.setup;
  useEffect(() => { void top.current?.scrollTo(0, 0); }, [step, back]);

  if (!ready) return null;
  if (!user) return <Navigate to="/welcome" replace />;
  if (step === "done") return <Navigate to="/" replace />;

  const move = (setup: Setup, interests?: string[] | null) => {
    setBack(false);
    void saveProfile({ setup, ...(interests ? { interests } : {}) });
  };
  const spotify = step === "spotify" && !back;
  return (
    <div className="setup" ref={top}>
      <div className="setup-card">
        <div className="setup-top">
          <span className="brand"><Logo /> HarmonyStream</span>
          {spotify && <button type="button" className="quiet-btn" onClick={() => setBack(true)}>Back</button>}
        </div>
        {spotify ? <SpotifyView setup onLeave={() => move("done")} /> : <InterestsView action="Continue" onDone={(picks) => move("spotify", picks)} onSpotify={(picks) => move("spotify", picks)} />}
      </div>
      <Toasts />
    </div>
  );
}
