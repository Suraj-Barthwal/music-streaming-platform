import { FormEvent, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, ApiError, PlaylistDetail, Track } from "../api";
import { Edit, Logo, Play, Trash } from "../components/icons";
import { DownloadAll } from "../components/DownloadAll";
import { TrackList } from "../components/TrackList";
import { useLibrary } from "../store/library";
import { usePlayer } from "../store/player";

export function PlaylistPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const load = useLibrary((s) => s.load);
  const playQueue = usePlayer((s) => s.playQueue);
  const [pl, setPl] = useState<PlaylistDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");

  useEffect(() => {
    setPl(null);
    setMissing(false);
    api<PlaylistDetail>(`/playlists/${id}`).then((p) => { setPl(p); setName(p.name); }).catch((e) => e instanceof ApiError && e.status === 404 && setMissing(true));
  }, [id]);

  if (missing) return <p className="empty">This playlist doesn't exist or you don't have access to it.</p>;
  if (!pl) return <p className="empty" aria-busy="true">Loading…</p>;

  const rename = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await api(`/playlists/${pl.id}`, { method: "PATCH", body: { name: name.trim() } });
    setPl({ ...pl, name: name.trim() });
    setEditing(false);
    void load();
  };
  const remove = async (t: Track) => {
    await api(`/playlists/${pl.id}/tracks/${t.videoId}`, { method: "DELETE" });
    setPl({ ...pl, tracks: pl.tracks.filter((x) => x.videoId !== t.videoId) });
    void load();
  };
  const del = async () => {
    if (!confirm(`Delete “${pl.name}”? This can't be undone.`)) return;
    await api(`/playlists/${pl.id}`, { method: "DELETE" });
    await load();
    navigate("/");
  };

  return (
    <>
      <header className="hero">
        <span className="hero-art">{pl.tracks[0] ? <img src={pl.tracks[0].thumbnail} alt="" /> : <Logo />}</span>
        <div>
          <p>Playlist</p>
          {editing ? (
            <form onSubmit={rename} className="rename"><input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={100} aria-label="Playlist name" /><button className="primary small">Save</button></form>
          ) : (
            <h1>{pl.name}</h1>
          )}
          <p>{pl.tracks.length} {pl.tracks.length === 1 ? "song" : "songs"}</p>
        </div>
      </header>
      <div className="actions">
        {!!pl.tracks.length && <button className="big-play" aria-label="Play playlist" onClick={() => playQueue(pl.tracks, 0)}><Play /></button>}
        <DownloadAll tracks={pl.tracks} />
        <button className="icon-btn lg" aria-label="Rename playlist" onClick={() => setEditing((e) => !e)}><Edit /></button>
        <button className="icon-btn lg" aria-label="Delete playlist" onClick={() => void del()}><Trash /></button>
      </div>
      <TrackList tracks={pl.tracks} onRemove={remove} empty="This playlist is empty. Search for songs and use the + button to add them." />
    </>
  );
}
