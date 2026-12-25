import { DragEvent, FormEvent, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, fmtTime, Track } from "../api";
import { Check, Chevron, Heart, Library, Play } from "../components/icons";
import { desktop, EXPORTIFY } from "../lib/desktop";
import type { Song } from "../lib/spotify/exportReader";
import { counts, Found, ImportJob, songCount, summary, toCheck } from "../lib/spotify/importer";
import { queries } from "../lib/spotify/matcher";
import { connectSpotify, importer, useImporter } from "../store/importer";
import { useLibrary } from "../store/library";
import { usePlayer } from "../store/player";
import "./setup.css";

/**
 * Move from Spotify: explain and connect, choose playlists, watch the import, fix what it could not find.
 * `setup` is true during the first-time setup, where starting an import or skipping both lead on to Home through `onLeave`.
 */
export function SpotifyView({ setup, onLeave }: { setup: boolean; onLeave: () => void }) {
  const job = useImporter((s) => s.job);
  const reading = useImporter((s) => s.reading);
  const toast = useLibrary((s) => s.toast);
  if (reading) return <div className="setup-wait" role="status"><span className="spinner large" />Reading your playlists…</div>;
  if (!job) return <Intro onSkip={onLeave} />;
  if (job.phase === "CHOOSING") {
    return (
      <Choose
        job={job}
        skip={setup ? "Skip for now" : "Cancel"}
        onSkip={() => { importer.close(); if (setup) onLeave(); }}
        onStart={() => {
          importer.start();
          if (setup) { toast("Importing in the background"); onLeave(); }
        }}
      />
    );
  }
  return <Progress job={job} onContinue={setup ? onLeave : undefined} />;
}

const FACTS = [
  "Exportify is a third-party service. It isn't made by or connected to HarmonyStream or Spotify.",
  "You log in on Spotify's own page. HarmonyStream never reads or stores your password.",
  "Exportify gets permission to read your playlists and Liked Songs. It builds the export file inside the window, on this computer.",
  "HarmonyStream uses only song names, artists, albums and lengths to find the same songs on YouTube. It saves the playlists to your HarmonyStream account.",
  "Some songs may be missing or match a different version.",
  "You can remove Exportify's access any time in your Spotify account settings.",
  ...(desktop ? ["Everything the Spotify window stored is deleted when it closes.", "“Continue with Google”, Apple or Facebook won't open in that window. If you use one of them, choose the browser option."] : []),
];

function Intro({ onSkip }: { onSkip: () => void }) {
  const problem = useImporter((s) => s.problem);
  const [other, setOther] = useState(!desktop);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const take = (f?: File | null) => { if (f) void importer.open(f, f.name); };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    take(e.dataTransfer.files[0]);
  };

  return (
    <div className="move" onDragOver={(e) => { e.preventDefault(); setOther(true); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
      <header className="setup-head">
        <h1>Move from Spotify</h1>
        <p>Bring your playlists and Liked Songs with you. It takes a few clicks.</p>
      </header>
      {problem && <p className="move-problem error" role="alert">{problem}</p>}
      <ol className="move-steps">
        <li>Log in on Spotify's own page</li>
        <li>{desktop ? "HarmonyStream presses Export All on exportify.app for you" : "Press Export All on exportify.app"}</li>
        <li>Choose what to import</li>
      </ol>
      <details className="move-how">
        <summary>How this works <Chevron /></summary>
        <ul>{FACTS.map((f) => <li key={f}>{f}</li>)}</ul>
      </details>

      {other && (
        <div className={`move-file ${over ? "over" : ""}`}>
          <strong>Use your browser or a file</strong>
          <p>Open exportify.app, log in and press Export All. Then choose the downloaded file, or drop it here.</p>
          <div className="move-row">
            <a className="soft-btn" href={EXPORTIFY} target="_blank" rel="noreferrer">1. Open exportify.app</a>
            <button type="button" className="soft-btn" onClick={() => file.current?.click()}>2. Choose the file</button>
          </div>
          <input ref={file} type="file" accept=".zip,.csv,.json,text/csv,application/zip" hidden onChange={(e) => { take(e.target.files?.[0]); e.target.value = ""; }} />
          <p>Works with Exportify's ZIP or CSV, Spotify's own data download, and any CSV with title and artist columns.</p>
        </div>
      )}

      <footer className="setup-foot">
        {desktop && <button type="button" className="primary" disabled={busy} onClick={() => { setBusy(true); void connectSpotify().finally(() => setBusy(false)); }}>{busy ? "Continue in the Spotify window" : "Connect Spotify"}</button>}
        {!other && <button type="button" className="soft-btn" onClick={() => setOther(true)}>Use my browser or a file</button>}
        <button type="button" className="quiet-btn" onClick={onSkip}>Skip for now</button>
        <small>You can do this later from Account.</small>
      </footer>
    </div>
  );
}

function Choose({ job, skip, onSkip, onStart }: { job: ImportJob; skip: string; onSkip: () => void; onStart: () => void }) {
  const all = job.lists.every((l) => l.chosen);
  const { total } = counts(job);
  return (
    <div className="move">
      <header className="setup-head">
        <h1>Choose what to import</h1>
        <p>Songs are matched in the background. You can keep listening.</p>
      </header>
      <div className="pick-title">
        <span className="setup-note">{songCount(total)} selected</span>
        <button type="button" className="quiet-btn" onClick={() => importer.chooseAll(!all)}>{all ? "Clear all" : "Select all"}</button>
      </div>
      <ul className="move-lists">
        {job.lists.map((l, i) => (
          <li key={`${l.liked}${l.name}`}>
            <label>
              <span className={`qart ${l.liked ? "liked" : ""}`}>{l.liked ? <Heart /> : <Library />}</span>
              <span className="track-meta"><span className="track-title">{l.name}</span><span className="track-artist">{songCount(l.songs.length)}</span></span>
              <input type="checkbox" checked={l.chosen} onChange={(e) => importer.choose(i, e.target.checked)} />
            </label>
          </li>
        ))}
      </ul>
      <footer className="setup-foot">
        <button type="button" className="primary" disabled={!total} onClick={onStart}>Import</button>
        <button type="button" className="quiet-btn" onClick={onSkip}>{skip}</button>
      </footer>
    </div>
  );
}

function Bar({ job }: { job: ImportJob }) {
  const { looked, total } = counts(job);
  return <div className="move-bar" role="progressbar" aria-label="Import progress" aria-valuemin={0} aria-valuemax={total} aria-valuenow={looked}><i style={{ width: `${(looked / Math.max(1, total)) * 100}%` }} /></div>;
}

function Progress({ job, onContinue }: { job: ImportJob; onContinue?: () => void }) {
  const waiting = useImporter((s) => s.waiting);
  const [fixing, setFixing] = useState<Song | null>(null);
  const [shown, setShown] = useState(50);
  const { looked, total } = counts(job);
  const done = job.phase === "DONE";
  const check = done ? toCheck(job) : [];
  return (
    <div className="move">
      <header className="setup-head">
        <h1>{done ? "Import finished" : job.phase === "PAUSED" ? "Import paused" : "Importing"}</h1>
        <p>{done ? `${summary(job)}. Your playlists are in Your Library.` : job.phase === "PAUSED" ? "Nothing is lost. Carry on whenever you like." : "You can leave this page and keep listening."}</p>
      </header>
      {!done && (
        <>
          <Bar job={job} />
          <p className={waiting ? "error" : "setup-note"} role="status">{waiting ?? `${looked.toLocaleString("en")} of ${songCount(total)}`}</p>
          <ul className="move-lists">
            {job.lists.filter((l) => l.chosen).map((l) => (
              <li key={`${l.liked}${l.name}`}><span className="track-title">{l.name}</span>{l.done ? <Check className="move-ok" aria-label="Done" /> : <span className="track-artist">{songCount(l.songs.length)}</span>}</li>
            ))}
          </ul>
        </>
      )}
      {check.length > 0 && (
        <section>
          <h2>Check these</h2>
          <p className="setup-note">Songs that weren't found, or that may be a different version.</p>
          <ul className="move-checks">
            {check.slice(0, shown).map(({ song, found }, i) => <CheckRow key={`${song.uri}${song.title}${i}`} song={song} found={found} onFix={() => setFixing(song)} />)}
          </ul>
          {check.length > shown && <button type="button" className="soft-btn" onClick={() => setShown(shown + 100)}>Show more</button>}
        </section>
      )}
      <footer className="setup-foot">
        {onContinue && <button type="button" className="primary" onClick={onContinue}>Continue</button>}
        {job.phase === "RUNNING" && <button type="button" className="soft-btn" onClick={() => void importer.pause()}>Pause</button>}
        {job.phase === "PAUSED" && <button type="button" className={onContinue ? "soft-btn" : "primary"} onClick={() => importer.start()}>Carry on</button>}
        {job.phase === "PAUSED" && <button type="button" className="quiet-btn" onClick={() => importer.close()}>Stop importing</button>}
        {done && <button type="button" className="soft-btn" onClick={() => importer.close()}>Import something else</button>}
      </footer>
      {fixing && <FixDialog song={fixing} onClose={() => setFixing(null)} />}
    </div>
  );
}

const describe = (s: Song) => [s.artists.join(", "), s.ms ? fmtTime(s.ms / 1000) : ""].filter(Boolean).join(" · ");

function Result({ t }: { t: Track }) {
  const playQueue = usePlayer((s) => s.playQueue);
  return (
    <button type="button" className="move-song" onClick={() => playQueue([t])} aria-label={`Play ${t.title}`}>
      <span className="move-thumb"><img src={t.thumbnail} alt="" loading="lazy" /><Play /></span>
      <span className="track-meta"><span className="track-title">{t.title}</span><span className="track-artist">{t.artist} · {fmtTime(t.duration)}</span></span>
    </button>
  );
}

function CheckRow({ song, found, onFix }: { song: Song; found: Found; onFix: () => void }) {
  return (
    <li>
      <span className="track-meta"><span className="track-title">{song.title}</span><span className="track-artist">{describe(song)}</span></span>
      {found.track ? <Result t={found.track} /> : <span className="error">Not found</span>}
      <span className="move-row">
        {found.track && <button type="button" className="soft-btn small" onClick={() => importer.keep(song)}>Keep it</button>}
        <button type="button" className="soft-btn small" onClick={onFix}>{found.track ? "Change" : "Find it"}</button>
      </span>
    </li>
  );
}

function FixDialog({ song, onClose }: { song: Song; onClose: () => void }) {
  const toast = useLibrary((s) => s.toast);
  const [text, setText] = useState(() => queries(song)[0]);
  const [asked, setAsked] = useState(text);
  const [found, setFound] = useState<Track[] | null>(null);
  const [saving, setSaving] = useState(false);
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { box.current?.showModal(); }, []);
  useEffect(() => {
    let live = true;
    setFound(null);
    api<{ tracks: Track[] }>(`/search?q=${encodeURIComponent(asked.slice(0, 100))}`)
      .then((r) => live && setFound(r.tracks))
      .catch(() => { if (live) { setFound([]); toast("Search failed. Check your connection."); } });
    return () => { live = false; };
  }, [asked, toast]);
  const submit = (e: FormEvent) => { e.preventDefault(); if (text.trim()) setAsked(text.trim()); };
  const use = async (t: Track) => {
    setSaving(true);
    if (await importer.fix(song, t)) onClose();
    else setSaving(false);
  };
  return (
    <dialog className="move-fix" ref={box} onClose={onClose} aria-labelledby="fix-title" onClick={(e) => e.target === box.current && onClose()}>
      <div>
        <h2 id="fix-title">Find “{song.title}”</h2>
        <p className="setup-note">{describe(song)}</p>
        <form onSubmit={submit} className="searchbox"><input value={text} maxLength={100} onChange={(e) => setText(e.target.value)} aria-label="Search" /><button className="quiet-btn">Search</button></form>
        {!found && <div className="setup-wait"><span className="spinner large" /></div>}
        {found && !found.length && <p className="empty">Nothing found. Try other words.</p>}
        <ul>{found?.map((t) => <li key={t.videoId}><Result t={t} /><button type="button" className="soft-btn small" disabled={saving} onClick={() => void use(t)}>Use</button></li>)}</ul>
        <button type="button" className="quiet-btn" onClick={onClose}>Close</button>
      </div>
    </dialog>
  );
}

/** Account > Move from Spotify. */
export function SpotifyPage() {
  const navigate = useNavigate();
  return <SpotifyView setup={false} onLeave={() => navigate("/account")} />;
}

/** On Home while an import runs, and afterwards until its report has been looked through. */
export function ImportCard() {
  const job = useImporter((s) => s.job);
  const waiting = useImporter((s) => s.waiting);
  if (!job || (job.phase === "DONE" && !toCheck(job).length)) return null;
  const { looked, total } = counts(job);
  return (
    <Link to="/spotify" className="setup-link import-card">
      <Library />
      <span>
        <strong>{{ CHOOSING: "Your Spotify playlists are ready", RUNNING: "Importing from Spotify", PAUSED: "Spotify import paused", DONE: "Spotify import finished" }[job.phase]}</strong>
        {job.phase === "RUNNING" && <Bar job={job} />}
        <small>{job.phase === "CHOOSING" ? "Choose what to import" : job.phase === "DONE" ? `${summary(job)}. Open to check the rest.` : waiting ?? `${looked.toLocaleString("en")} of ${songCount(total)}`}</small>
      </span>
      <Chevron className="point-right" />
    </Link>
  );
}
