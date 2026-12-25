import { FormEvent, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useLibrary } from "../store/library";
import { usePlayer } from "../store/player";
import { Heart, Home, Library, Logo, Plus, Search } from "./icons";
import { AccountMenu } from "./AccountMenu";
import { DownloadIcon } from "./offline-icons";
import { PlayerBar } from "./PlayerBar";
import { Toasts } from "./Toasts";

export function Layout() {
  const { playlists, load, createPlaylist } = useLibrary();
  const navigate = useNavigate();
  const loc = useLocation();
  const [q, setQ] = useState(new URLSearchParams(loc.search).get("q") ?? "");

  useEffect(() => { void load().catch(() => {}); }, [load]);

  // Global shortcuts: Space = play/pause, Shift+→/← = next/previous.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (["INPUT", "TEXTAREA", "BUTTON"].includes(el.tagName)) return;
      const p = usePlayer.getState();
      if (e.code === "Space") { e.preventDefault(); p.togglePlay(); }
      else if (e.shiftKey && e.code === "ArrowRight") p.next();
      else if (e.shiftKey && e.code === "ArrowLeft") p.prev();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // On the search page, results follow the typing.
  useEffect(() => {
    const text = q.trim();
    if (loc.pathname !== "/search" || text.length < 2 || text === new URLSearchParams(loc.search).get("q")) return;
    const timer = window.setTimeout(() => navigate(`/search?q=${encodeURIComponent(text)}`, { replace: true }), 450);
    return () => window.clearTimeout(timer);
  }, [q]); // only typing starts a search, not coming back to the page

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (q.trim()) navigate(`/search?q=${encodeURIComponent(q.trim())}`);
  };
  const newPlaylist = async () => {
    const p = await createPlaylist(`My playlist #${playlists.length + 1}`);
    navigate(`/playlist/${p.id}`);
  };

  return (
    <div className="shell">
      <aside className="sidebar">
        <NavLink to="/" className="brand"><Logo /> HarmonyStream</NavLink>
        <nav className="panel nav">
          <NavLink to="/" end><Home /> Home</NavLink>
          <NavLink to="/search"><Search /> Search</NavLink>
          <NavLink to="/liked"><Heart /> Liked Songs</NavLink>
          <NavLink to="/offline"><DownloadIcon /> Offline</NavLink>
        </nav>
        <div className="panel library">
          <div className="library-head">
            <span><Library /> Your Library</span>
            <button className="icon-btn" aria-label="Create playlist" onClick={() => void newPlaylist()}><Plus /></button>
          </div>
          <ul>
            {playlists.map((p) => (
              <li key={p.id}>
                <NavLink to={`/playlist/${p.id}`}>
                  {p.cover ? <img src={p.cover} alt="" /> : <span className="cover-ph"><Logo /></span>}
                  <span className="track-meta"><span className="track-title">{p.name}</span><span className="track-artist">Playlist · {p.trackCount} {p.trackCount === 1 ? "song" : "songs"}</span></span>
                </NavLink>
              </li>
            ))}
          </ul>
          {!playlists.length && <p className="empty small">Create your first playlist with the + button.</p>}
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <form onSubmit={submit} className="searchbox" role="search">
            <Search />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="What do you want to play?" aria-label="Search songs and artists" maxLength={100} />
          </form>
          <AccountMenu />
        </header>
        <div className="content"><Outlet /></div>
      </main>

      <PlayerBar />

      <nav className="tabbar" aria-label="Primary">
        <NavLink to="/" end><Home /> Home</NavLink>
        <NavLink to="/search"><Search /> Search</NavLink>
        <NavLink to="/liked"><Heart /> Liked</NavLink>
        <NavLink to="/offline"><DownloadIcon /> Offline</NavLink>
      </nav>

      <Toasts />
    </div>
  );
}
