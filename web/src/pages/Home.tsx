import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { fmtTime, Track } from "../api";
import { Heart, Logo, Play } from "../components/icons";
import { useAuth } from "../store/auth";
import { useHome } from "../store/home";
import { useLibrary } from "../store/library";
import { usePlayer } from "../store/player";
import { ImportCard } from "./Spotify";

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Still up?" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function Card({ t }: { t: Track }) {
  const playRadio = usePlayer((s) => s.playRadio);
  return (
    <button className="card" onClick={() => playRadio(t)} aria-label={`Play ${t.title} by ${t.artist}`}>
      <span className="card-art">
        <img src={t.thumbnail} alt="" loading="lazy" />
        {t.duration > 0 && <span className="card-time">{fmtTime(t.duration)}</span>}
        <span className="card-play"><Play /></span>
      </span>
      <span className="card-title">{t.title}</span>
      <span className="card-sub">{t.artist}</span>
    </button>
  );
}

function Row({ title, tracks }: { title: string; tracks: Track[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const scroll = (dir: 1 | -1) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.85, behavior: "smooth" });
  return (
    <section>
      <div className="row-head">
        <h2>{title}</h2>
        <div className="row-arrows">
          <button className="arrow" aria-label={`Scroll ${title} left`} onClick={() => scroll(-1)}>&lsaquo;</button>
          <button className="arrow" aria-label={`Scroll ${title} right`} onClick={() => scroll(1)}>&rsaquo;</button>
        </div>
      </div>
      <div className="row" ref={ref}>
        {tracks.map((t) => <Card key={t.videoId} t={t} />)}
      </div>
    </section>
  );
}

function QuickAccess() {
  const playlists = useLibrary((s) => s.playlists);
  return (
    <div className="quick">
      <Link to="/liked" className="qtile">
        <span className="qart liked"><Heart /></span>
        <span className="qname">Liked Songs</span>
      </Link>
      {playlists.slice(0, 7).map((p) => (
        <Link key={p.id} to={`/playlist/${p.id}`} className="qtile">
          <span className="qart">{p.cover ? <img src={p.cover} alt="" /> : <Logo />}</span>
          <span className="qname">{p.name}</span>
        </Link>
      ))}
    </div>
  );
}

const Skeleton = () => (
  <section aria-busy="true">
    <div className="sk-title" />
    <div className="row">{Array.from({ length: 6 }, (_, i) => <div key={i} className="card sk" />)}</div>
  </section>
);

export function HomePage() {
  const id = useAuth((s) => s.user?.id);
  const interests = useAuth((s) => s.user?.interests);
  const { recent, feed, browse, done, load } = useHome();
  useEffect(() => { if (id && interests) void load(id, interests); }, [id, interests, load]);

  return (
    <>
      <h1 className="page-title">{greeting()}</h1>
      <ImportCard />
      <QuickAccess />
      {recent.length > 0 && <Row title="Jump back in" tracks={recent} />}
      {[...feed, ...browse].map((s) => <Row key={s.id} title={s.title} tracks={s.tracks} />)}
      {!done && !browse.length && <><Skeleton /><Skeleton /></>}
      {done && !browse.length && !feed.length && <p className="empty">Couldn't load recommendations. Search for a song to get started.</p>}
    </>
  );
}
