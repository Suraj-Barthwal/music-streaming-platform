import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, Track } from "../api";
import { TrackList } from "../components/TrackList";
import { lookUp } from "../prefetch";

export function SearchPage() {
  const [params] = useSearchParams();
  const q = params.get("q")?.trim() ?? "";
  const [tracks, setTracks] = useState<Track[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "done" | "error">("idle");

  useEffect(() => {
    if (!q) return setState("idle");
    let cancelled = false;
    setState("loading");
    api<{ tracks: Track[] }>(`/search?q=${encodeURIComponent(q)}`)
      .then((r) => !cancelled && (setTracks(r.tracks), setState("done")))
      .catch(() => !cancelled && setState("error"));
    return () => { cancelled = true; };
  }, [q]);

  // Most people play one of the first results, so have those ready.
  useEffect(() => {
    if (state !== "done" || !tracks.length) return;
    const timer = window.setTimeout(() => lookUp(...tracks.slice(0, 2).map((t) => t.videoId)), 400);
    return () => window.clearTimeout(timer);
  }, [state, tracks]);

  if (!q) return <><h1 className="page-title">Search</h1><p className="empty">Search for songs, artists or albums using the box above.</p></>;
  return (
    <>
      <h1 className="page-title">Results for “{q}”</h1>
      {state === "loading" && <p className="empty" aria-busy="true">Searching…</p>}
      {state === "error" && <p className="empty">Search is unavailable right now. Check your connection and try again.</p>}
      {state === "done" && <TrackList tracks={tracks} radio empty={`No songs found for “${q}”. Try a different spelling.`} />}
    </>
  );
}
