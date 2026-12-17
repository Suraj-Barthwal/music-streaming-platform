import { Track } from "../api";
import { useOffline } from "../store/offline";
import { DownloadedIcon, DownloadIcon } from "./offline-icons";
import "./offline.css";

export function DownloadButton({ track }: { track: Track }) {
  const have = useOffline((s) => s.ids.has(track.videoId));
  const pct = useOffline((s) => s.progress[track.videoId]);
  const download = useOffline((s) => s.download);
  const remove = useOffline((s) => s.remove);
  const busy = pct !== undefined;
  const label = have ? `Remove download of ${track.title}` : busy ? `Downloading ${track.title}` : `Download ${track.title}`;
  return (
    <button className={`icon-btn dl ${have ? "on" : ""}`} disabled={busy} aria-label={label} title={have ? "Downloaded. Click to remove" : "Download for offline"} onClick={() => (have ? void remove(track.videoId) : void download(track))}>
      {busy ? <span className="dl-pct">{pct > 0 ? `${Math.round(pct * 100)}%` : "…"}</span> : have ? <DownloadedIcon /> : <DownloadIcon />}
    </button>
  );
}
