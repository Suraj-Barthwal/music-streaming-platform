import { useEffect, useRef, useState } from "react";
import { fmtTime, Track } from "../api";
import { useLibrary } from "../store/library";
import { usePlayer } from "../store/player";
import { lookUp } from "../prefetch";
import { DownloadButton } from "./DownloadButton";
import { Heart, HeartFill, Pause, Play, Plus, Trash } from "./icons";

let hoverTimer = 0;

export function AddMenu({ track }: { track: Track }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const { playlists, addToPlaylist, createPlaylist } = useLibrary();

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div className="menu-wrap" ref={ref}>
      <button className="icon-btn" aria-label={`Add ${track.title} to playlist`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Plus />
      </button>
      {open && (
        <div className="menu" role="menu">
          <p className="menu-title">Add to playlist</p>
          <div className="menu-list">
            {playlists.map((p) => (
              <button key={p.id} role="menuitem" onClick={() => { void addToPlaylist(p.id, track); setOpen(false); }}>
                {p.name}
              </button>
            ))}
            {!playlists.length && <p className="menu-empty">No playlists yet</p>}
          </div>
          <form
            className="menu-new"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!name.trim()) return;
              const p = await createPlaylist(name.trim());
              await addToPlaylist(p.id, track);
              setName("");
              setOpen(false);
            }}
          >
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New playlist name" maxLength={100} aria-label="New playlist name" />
            <button type="submit" disabled={!name.trim()}>Create</button>
          </form>
        </div>
      )}
    </div>
  );
}

export function TrackList({ tracks, onRemove, empty, radio }: { tracks: Track[]; onRemove?: (t: Track) => void; empty?: string; radio?: boolean }) {
  const { current, playing, queue, playQueue, playRadio, togglePlay } = usePlayer();
  // radio: picking a song continues with related songs. Otherwise the list itself is the queue.
  const play = (i: number) => (radio ? playRadio(tracks[i]) : playQueue(tracks, i));
  const { liked, toggleLike } = useLibrary();

  if (!tracks.length) return <p className="empty">{empty ?? "Nothing here yet."}</p>;

  return (
    <ul className="tracklist">
      {tracks.map((t, i) => {
        const active = current?.videoId === t.videoId;
        const isLiked = liked.has(t.videoId);
        return (
          <li key={t.videoId} className={`track ${active ? "active" : ""}`} onDoubleClick={() => play(i)} onPointerEnter={() => { window.clearTimeout(hoverTimer); hoverTimer = window.setTimeout(() => lookUp(t.videoId), 150); }} onPointerLeave={() => window.clearTimeout(hoverTimer)}>
            <button
              className="track-play"
              aria-label={active && playing ? `Pause ${t.title}` : `Play ${t.title}`}
              onClick={() => (active && (radio || queue === tracks) ? togglePlay() : play(i))}
            >
              <span className="track-num">{active && playing ? <span className="eq" aria-hidden="true"><i /><i /><i /></span> : i + 1}</span>
              <span className="track-icon">{active && playing ? <Pause /> : <Play />}</span>
            </button>
            <img src={t.thumbnail} alt="" loading="lazy" className="track-thumb" />
            <div className="track-meta">
              <span className="track-title">{t.title}</span>
              <span className="track-artist">{t.artist}</span>
            </div>
            <button className={`icon-btn like ${isLiked ? "on" : ""}`} aria-pressed={isLiked} aria-label={isLiked ? `Unlike ${t.title}` : `Like ${t.title}`} onClick={() => void toggleLike(t)}>
              {isLiked ? <HeartFill /> : <Heart />}
            </button>
            <AddMenu track={t} />
            <DownloadButton track={t} />
            {onRemove && (
              <button className="icon-btn" aria-label={`Remove ${t.title} from playlist`} onClick={() => onRemove(t)}>
                <Trash />
              </button>
            )}
            <span className="track-time">{fmtTime(t.duration)}</span>
          </li>
        );
      })}
    </ul>
  );
}
