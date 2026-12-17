import { useState } from "react";
import { usePlayer } from "../store/player";
import { useSettings } from "../store/settings";
import "./transition-banner.css";

const tidy = (s: string) => {
  const c = s.replace(/[(\[][^)\]]*[)\]]/g, "").replace(/\s+/g, " ").trim() || s;
  return c.length > 38 ? `${c.slice(0, 37)}…` : c;
};

/** A glass layer over the player island. The title sweeps right to left once, in exactly the fade time. */
export function TransitionBanner() {
  const tr = usePlayer((s) => s.transition);
  const enabled = useSettings((s) => s.banner);
  const [doneId, setDoneId] = useState(0);
  if (!enabled || !tr || tr.id === doneId) return null;
  return (
    <div
      key={tr.id}
      className="tb"
      style={{ ["--dur" as string]: `${tr.ms}ms` }}
      aria-hidden="true"
      onAnimationEnd={(e) => e.target === e.currentTarget && setDoneId(tr.id)}
    >
      <div className="tb-glass" />
      <div className="tb-clip">
        <div className="tb-track">
          <span className="tb-new">{tidy(tr.to.title)}</span>
          <span className="tb-artist">{tr.to.artist}</span>
        </div>
      </div>
      <div className="tb-line" />
    </div>
  );
}
