import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Chevron, Close, Library, Logo, Search } from "../components/icons";
import { ALL, Board, board as boardOf, custom, find, Group, GROUPS, search, showAll, Taste, toggle as togglePick } from "../lib/tastes";
import { interestsDraft, saveProfile, useAuth } from "../store/auth";
import { useLibrary } from "../store/library";
import "./setup.css";

const HUES: Record<Group, number> = { LANGUAGES: 18, GENRES: 262, MOODS: 325, ACTIVITIES: 200, ERAS: 42, ARTISTS: 160 };
/** Each choice has its own colours: near its group's for most, all around the wheel for artists. */
function colours(t: Taste) {
  const h = [...t.id].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) | 0, 0) >>> 3;
  const hue = t.group === "ARTISTS" ? h % 360 : (HUES[t.group] + (h % 50) - 25 + 360) % 360;
  return `linear-gradient(135deg, hsl(${hue} 72% 62%), hsl(${(hue + 40) % 360} 68% 36%))`;
}
const mark = (t: Taste) => t.mark || (t.group === "ARTISTS" ? t.name.split(" ").map((w) => /[\p{L}\p{N}]/u.exec(w)?.[0] ?? "").join("").slice(0, 2).toUpperCase() : "");

function Chip({ t, on, label, onClick }: { t: Taste; on: boolean; label?: string; onClick: () => void }) {
  return (
    <button type="button" className={`pick ${on ? "on" : ""}`} aria-pressed={on} onClick={onClick}>
      <span className="pick-art" style={on ? undefined : { background: colours(t) }} aria-hidden="true">{on ? <Check /> : mark(t) || <Logo />}</span>
      {label ?? t.name}
    </button>
  );
}

/**
 * What the user likes to listen to: the first page of the setup, and Account > Edit interests.
 * `onDone` gets the picks, or null when skipped. `onSpotify` also gets them, to move on to the Spotify page.
 */
export function InterestsView({ action, onDone, onSpotify }: { action: string; onDone: (picks: string[] | null) => void; onSpotify: (picks: string[]) => void }) {
  const user = useAuth((s) => s.user)!;
  const toast = useLibrary((s) => s.toast);
  const [board, setBoard] = useState<Board>(() => boardOf(interestsDraft.get(user.id) ?? user.interests));
  const [text, setText] = useState("");
  const strip = useRef<HTMLDivElement>(null);
  const searching = !!text.trim();

  // Picks stay where they are in the row, so slide along to what is new after them.
  useEffect(() => {
    const row = strip.current;
    const last = row?.querySelectorAll<HTMLElement>(".pick.on");
    const el = last?.[last.length - 1];
    if (row) row.scrollTo({ left: el ? el.offsetLeft - 16 : 0, behavior: "smooth" });
  }, [board.suggested]);

  const toggle = (id: string, from?: Group) => {
    const next = togglePick(board, id, from);
    if (next === board) return toast("That's plenty to go on. Remove one to add another.");
    setBoard(next);
    interestsDraft.set(user.id, next.picked);
  };
  const chip = (id: string, from?: Group) => {
    const t = find(id);
    return t && <Chip key={id} t={t} on={board.picked.includes(id)} onClick={() => toggle(id, from)} />;
  };

  const found = useMemo(() => search(text), [text]);
  const own = find(custom(text));

  return (
    <div className="interests">
      <header className="setup-head">
        <h1>What do you like to listen to?</h1>
        <p>New choices appear as you pick, and Home follows your taste.</p>
        <button type="button" className="setup-link" onClick={() => onSpotify(board.picked)}>
          <Library />
          <span><strong>Already use Spotify?</strong><small>Bring your playlists and liked songs</small></span>
          <Chevron className="point-right" />
        </button>
      </header>

      <div className="pick-bar">
        <div className="searchbox">
          <Search />
          <input value={text} maxLength={40} placeholder="Search artists, genres, moods" aria-label="Search artists, genres and moods" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setText("")} />
          {text && <button type="button" className="icon-btn" aria-label="Clear search" onClick={() => setText("")}><Close /></button>}
        </div>
        {!searching && (
          <section aria-label="You may also like">
            <h2>You may also like</h2>
            <div className="pick-strip" ref={strip}>{board.suggested.map((id) => chip(id))}</div>
          </section>
        )}
      </div>

      {searching ? (
        <section className="pick-results">
          <div className="picks">
            {found.slice(0, 30).map((t) => chip(t.id))}
            {/* Anything not in the lists can still be added by name. */}
            {own && !found.some((t) => t.id === own.id) && <Chip t={own} on={board.picked.includes(own.id)} label={board.picked.includes(own.id) ? own.name : `Add “${own.name}”`} onClick={() => toggle(own.id)} />}
          </div>
          {!found.length && <p className="setup-note">Not in our lists, but you can add it and Home will look for it.</p>}
        </section>
      ) : (
        GROUPS.map((g) => {
          const ids = board.groups[g.id];
          return (
            <section key={g.id}>
              <div className="pick-title">
                <h2>{g.title}</h2>
                {ALL.some((t) => t.group === g.id && !ids.includes(t.id)) && <button type="button" className="quiet-btn" onClick={() => setBoard(showAll(board, g.id))}>Show all</button>}
              </div>
              <div className="picks">{ids.map((id) => chip(id, g.id))}</div>
            </section>
          );
        })
      )}

      <footer className="setup-foot">
        <button type="button" className="primary" onClick={() => onDone(board.picked)}>{action}</button>
        <button type="button" className="quiet-btn" onClick={() => onDone(null)}>Skip</button>
      </footer>
    </div>
  );
}

/** Account > Edit interests. */
export function InterestsPage() {
  const navigate = useNavigate();
  const user = useAuth((s) => s.user)!;
  const toast = useLibrary((s) => s.toast);
  const save = (interests: string[]) => void saveProfile({ interests }).then((sent) => toast(sent ? "Interests saved" : "Saved on this device. Your account updates when you're online."));
  return (
    <InterestsView
      action="Save"
      onDone={(picks) => {
        if (picks) save(picks);
        else interestsDraft.set(user.id, null);
        navigate("/account");
      }}
      onSpotify={(picks) => { save(picks); navigate("/spotify"); }}
    />
  );
}
