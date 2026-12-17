import { Track } from "../api";
import { useOffline } from "../store/offline";
import { DownloadedIcon, DownloadIcon } from "./offline-icons";
import "./offline.css";

export function DownloadAll({ tracks }: { tracks: Track[] }) {
  const ids = useOffline((s) => s.ids);
  const progress = useOffline((s) => s.progress);
  const downloadMany = useOffline((s) => s.downloadMany);
  if (!tracks.length) return null;
  const all = tracks.every((t) => ids.has(t.videoId));
  const busy = tracks.some((t) => t.videoId in progress);
  return (
    <button className={`dl-all ${all ? "on" : ""}`} disabled={all || busy} onClick={() => void downloadMany(tracks)}>
      {all ? <DownloadedIcon /> : <DownloadIcon />} {all ? "Downloaded" : busy ? "Downloading…" : "Download"}
    </button>
  );
}
