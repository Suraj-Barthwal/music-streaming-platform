import { useEffect, useMemo, useState } from "react";
import { Play } from "../components/icons";
import { DownloadIcon } from "../components/offline-icons";
import { TrackList } from "../components/TrackList";
import { useOffline } from "../store/offline";
import { usePlayer } from "../store/player";

const fmtSize = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);

export function OfflinePage() {
  const items = useOffline((s) => s.items);
  const clear = useOffline((s) => s.clear);
  const playQueue = usePlayer((s) => s.playQueue);
  const tracks = useMemo(() => items.map((i) => i.track), [items]);
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);

  return (
    <>
      <header className="hero">
        <span className="hero-art"><DownloadIcon /></span>
        <div>
          <p>On this device</p>
          <h1>Offline</h1>
          <p>{tracks.length} {tracks.length === 1 ? "song" : "songs"} · {fmtSize(items.reduce((n, i) => n + i.size, 0))}</p>
        </div>
      </header>
      {!online && <p className="offline-note" role="status">You're offline. Downloaded songs still play.</p>}
      {!!tracks.length && (
        <div className="actions">
          <button className="big-play" aria-label="Play offline songs" onClick={() => playQueue(tracks, 0)}><Play /></button>
          <button className="dl-all" onClick={() => confirm("Remove all downloads from this device?") && void clear()}>Remove all</button>
        </div>
      )}
      <TrackList tracks={tracks} empty="Nothing downloaded yet. Use the download button on a song, or Download on a playlist." />
    </>
  );
}
