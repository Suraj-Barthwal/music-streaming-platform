import { useEffect, useState } from "react";
import { api, Track } from "../api";
import { Heart, Play } from "../components/icons";
import { DownloadAll } from "../components/DownloadAll";
import { TrackList } from "../components/TrackList";
import { useLibrary } from "../store/library";
import { usePlayer } from "../store/player";

export function LikedPage() {
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const likedCount = useLibrary((s) => s.liked.size);
  const playQueue = usePlayer((s) => s.playQueue);

  // Re-fetch when a like is toggled so removed songs disappear.
  useEffect(() => {
    api<{ tracks: Track[] }>("/library/likes").then((r) => setTracks(r.tracks)).catch(() => setTracks([]));
  }, [likedCount]);

  return (
    <>
      <header className="hero liked"><span className="hero-art"><Heart /></span><div><p>Playlist</p><h1>Liked Songs</h1><p>{tracks?.length ?? 0} songs</p></div></header>
      {!!tracks?.length && (
        <div className="actions">
          <button className="big-play" aria-label="Play all liked songs" onClick={() => playQueue(tracks, 0)}><Play /></button>
          <DownloadAll tracks={tracks} />
        </div>
      )}
      {tracks && <TrackList tracks={tracks} empty="Songs you like will show up here. Tap the heart on any track." />}
    </>
  );
}
