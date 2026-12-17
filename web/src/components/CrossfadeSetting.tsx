import { canFade, useSettings } from "../store/settings";
import "./settings.css";

export function CrossfadeSetting() {
  const crossfade = useSettings((s) => s.crossfade);
  const setCrossfade = useSettings((s) => s.setCrossfade);
  const banner = useSettings((s) => s.banner);
  const setBanner = useSettings((s) => s.setBanner);
  return (
    <div className="acct-card playback">
      <h2>Playback</h2>
      <label htmlFor="xf">
        Crossfade <strong>{!canFade ? "Unavailable" : crossfade === 0 ? "Off" : `${crossfade} s`}</strong>
      </label>
      <input id="xf" type="range" min={0} max={12} step={1} value={crossfade} disabled={!canFade} onChange={(e) => setCrossfade(Number(e.target.value))} />
      <label className="toggle">
        <input type="checkbox" checked={banner} onChange={(e) => setBanner(e.target.checked)} />
        Show the song title banner when the song changes
      </label>
      <p className="hint">
        {canFade
          ? "Blends the end of a song into the next one. It only applies when a song finishes on its own; skipping cuts straight to the next song. Saved on this device."
          : "This device doesn't allow volume changes in the browser, so crossfade can't run here."}
      </p>
    </div>
  );
}
