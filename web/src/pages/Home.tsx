import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, fmtTime, Shelf, Track } from "../api";
import { Heart, Logo, Play } from "../components/icons";
import { interestShelves } from "../lib/interests";
import { useAuth } from "../store/auth";
import { useLibrary } from "../store/library";
import { usePlayer } from "../store/player";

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

type Seed = { id: string; title: string; why: "liked" | "played" };

export function HomePage() {
  const interestKey = useAuth((s) => (s.user?.interests ?? []).join("|"));
  const [shelves, setShelves] = useState<Shelf[] | null>(null);
  const [recent, setRecent] = useState<Track[]>([]);
  const [feed, setFeed] = useState<Shelf[] | null>(null);
  const [forYou, setForYou] = useState<Shelf[]>([]);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const picked = interestKey ? interestKey.split("|") : [];
    const browse = () =>
      api<{ shelves: Shelf[] }>("/browse")
        .then((r) => { if (!cancelled) setShelves(r.shelves); })
        .catch(() => { if (!cancelled) setError(true); });

    (async () => {
      const list = (path: string) => api<{ tracks: Track[] }>(path).then((r) => r.tracks).catch(() => [] as Track[]);
      const [likes, played] = await Promise.all([list("/library/likes"), list("/library/history?limit=12")]);
      if (cancelled) return;
      setRecent(played);

      // Starting songs for "Made for you": your latest likes and plays.
      const seeds: Seed[] = [];
      const used = new Set<string>();
      const add = (t: Track, why: Seed["why"]) => {
        if (!used.has(t.videoId)) {
          used.add(t.videoId);
          seeds.push({ id: t.videoId, title: t.title, why });
        }
      };
      likes.slice(0, 3).forEach((t) => add(t, "liked"));
      played.slice(0, 3).forEach((t) => add(t, "played"));
      const exclude = Array.from(new Set([...likes, ...played].map((t) => t.videoId))).slice(0, 800);

      if (seeds.length) {
        api<{ shelves: Shelf[] }>("/feed", { method: "POST", body: { seeds, exclude } })
          .then((r) => { if (!cancelled) setFeed(r.shelves); })
          .catch(() => { if (!cancelled) setFeed([]); });
      } else {
        setFeed([]);
      }

      // Interest shelves. The more you listen, the fewer of these and the more "Made for you".
      if (!picked.length) {
        void browse();
        return;
      }
      const mine = await interestShelves(picked, seeds.length >= 3 ? 2 : 4, new Set(exclude));
      if (cancelled) return;
      setForYou(mine);
      if (mine.length) setShelves([]);
      else void browse();
    })();

    return () => {
      cancelled = true;
    };
  }, [interestKey]);

  const nothing = !error && shelves !== null && !shelves.length && !feed?.length && !forYou.length;

  return (
    <>
      <h1 className="page-title">{greeting()}</h1>
      <QuickAccess />
      {recent.length > 0 && <Row title="Jump back in" tracks={recent} />}
      {feed === null && (
        <section aria-busy="true">
          <div className="sk-title" />
          <div className="row">{Array.from({ length: 6 }, (_, i) => <div key={i} className="card sk" />)}</div>
        </section>
      )}
      {feed?.map((s) => <Row key={s.id} title={s.title} tracks={s.tracks} />)}
      {forYou.map((s) => <Row key={s.id} title={s.title} tracks={s.tracks} />)}
      {error && <p className="empty">Couldn't load recommendations. Search for a song to get started.</p>}
      {shelves === null && !error && feed !== null && (
        <section aria-busy="true">
          <div className="sk-title" />
          <div className="row">{Array.from({ length: 6 }, (_, i) => <div key={i} className="card sk" />)}</div>
        </section>
      )}
      {shelves?.map((s) => <Row key={s.id} title={s.title} tracks={s.tracks} />)}
      {nothing && <p className="empty">Nothing to recommend yet. Search for a song to get started.</p>}
    </>
  );
}