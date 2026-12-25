import { useEffect } from "react";
import { useEngine } from "../store/engine";

/** The part that finds songs. YouTube changes often, so it can update itself between app versions. */
export function EngineSetting() {
  const { status, lastStart, load, setAuto, update } = useEngine();
  const busy = status?.update.phase === "checking" || status?.update.phase === "downloading";
  useEffect(() => {
    void load();
    if (!busy) return;
    const timer = window.setInterval(() => void load(), 1000);
    return () => window.clearInterval(timer);
  }, [load, busy]);
  if (!status) return null;
  return (
    <div className="acct-panel">
      <h2>Music engine</h2>
      <p>
        yt-dlp {status.version ?? "is starting"}
        {lastStart !== null && <><br />Last song started in {(lastStart / 1000).toFixed(1)} s</>}
      </p>
      <label className="toggle"><input type="checkbox" checked={status.auto} onChange={(e) => void setAuto(e.target.checked)} /> Keep it up to date</label>
      <p>Each update is checked before it is used. If it doesn't work, the version before it stays.</p>
      <button type="button" className="acct-logout" disabled={busy} onClick={() => void update()}>{busy ? "Checking…" : "Check now"}</button>
      {status.update.message && <p role="status">{status.update.message}</p>}
    </div>
  );
}
