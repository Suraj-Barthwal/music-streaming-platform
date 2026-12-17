import { useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { Logo } from "../components/icons";
import { RELATED } from "../lib/related";
import { supabase } from "../lib/supabase";
import { useAuth } from "../store/auth";
import "./onboarding.css";

const GROUPS = [
  {
    title: "Languages",
    items: ["Hindi", "Punjabi", "English", "Tamil", "Telugu", "Malayalam", "Kannada", "Bengali", "Marathi", "Gujarati", "Haryanvi", "Bhojpuri", "Korean", "Spanish"],
  },
  {
    title: "Artists",
    items: ["Arijit Singh", "Shreya Ghoshal", "Atif Aslam", "Pritam", "A. R. Rahman", "Diljit Dosanjh", "AP Dhillon", "Sidhu Moose Wala", "Badshah", "Honey Singh", "Jubin Nautiyal", "Neha Kakkar", "Darshan Raval", "Armaan Malik", "Sonu Nigam", "Kishore Kumar", "Lata Mangeshkar", "Mohammed Rafi", "Taylor Swift", "The Weeknd", "Drake", "Ed Sheeran", "Billie Eilish", "Dua Lipa", "Bruno Mars", "Coldplay", "BTS", "Imagine Dragons"],
  },
  {
    title: "Genres and moods",
    items: ["Bollywood", "Romantic", "Sad songs", "Party", "Lo-fi", "Hip-hop", "Pop", "Rock", "Indie", "EDM", "Devotional", "Ghazal", "Classical", "Retro 90s", "Workout", "Chill", "K-pop"],
  },
];
const BASE = new Set(GROUPS.flatMap((g) => g.items));
const MIN = 3;
const MAX = 40;

export function OnboardingPage() {
  const user = useAuth((s) => s.user);
  const ready = useAuth((s) => s.ready);
  const nav = useNavigate();
  const editing = useSearchParams()[0].has("edit");
  const [picked, setPicked] = useState<string[] | null>(null);
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!ready) return null;
  if (!user) return <Navigate to="/welcome" replace />;
  if (user.onboarded && !editing) return <Navigate to="/" replace />;

  const list = picked ?? user.interests;
  const has = (n: string) => list.some((x) => x.toLowerCase() === n.toLowerCase());
  const toggle = (name: string) =>
    setPicked(has(name) ? list.filter((x) => x.toLowerCase() !== name.toLowerCase()) : list.length >= MAX ? list : [...list, name]);
  const addCustom = () => {
    const n = custom.trim().slice(0, 60);
    if (n && !has(n)) toggle(n);
    setCustom("");
  };

  // Related names for everything picked so far: newest picks first, a little from each.
  const taken = new Set(list.map((n) => n.toLowerCase()));
  const suggestions: string[] = [];
  for (let i = 0; i < 6; i++) {
    for (const p of [...list].reverse()) {
      const r = RELATED[p]?.[i];
      if (r && !taken.has(r.toLowerCase())) {
        taken.add(r.toLowerCase());
        suggestions.push(r);
      }
    }
  }
  const shown = suggestions.slice(0, 18);
  const extras = list.filter((n) => !BASE.has(n));

  const chip = (name: string) => (
    <button key={name} type="button" className={`onb-chip ${has(name) ? "on" : ""}`} aria-pressed={has(name)} onClick={() => toggle(name)}>
      {name}
    </button>
  );

  const save = async (interests: string[]) => {
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.updateUser({ data: { interests, onboarded: true } });
    if (error) {
      setError(error.message);
      setBusy(false);
      return;
    }
    useAuth.setState((s) => (s.user ? { user: { ...s.user, interests, onboarded: true } } : s));
    nav("/", { replace: true });
  };

  return (
    <div className="onb">
      <div className="onb-card">
        <div className="brand big"><Logo /> HarmonyStream</div>
        <h1>What do you like to listen to?</h1>
        <p className="onb-sub">Pick at least {MIN}. New choices appear as you pick, and your home page keeps adapting as you listen.</p>

        {extras.length > 0 && (
          <section>
            <h2>Your picks</h2>
            <div className="onb-chips">{extras.map(chip)}</div>
          </section>
        )}
        {shown.length > 0 && (
          <section className="onb-sug">
            <h2>More like your picks</h2>
            <div className="onb-chips">{shown.map(chip)}</div>
          </section>
        )}
        {GROUPS.map((g) => (
          <section key={g.title}>
            <h2>{g.title}</h2>
            <div className="onb-chips">{g.items.map(chip)}</div>
          </section>
        ))}
        <section>
          <h2>Something else?</h2>
          <div className="onb-add">
            <input
              value={custom}
              maxLength={60}
              placeholder="Type an artist or genre"
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addCustom();
                }
              }}
            />
            <button type="button" onClick={addCustom} disabled={!custom.trim()}>Add</button>
          </div>
        </section>

        {error && <p className="error" role="alert">{error}</p>}
        <div className="onb-actions">
          <button className="primary" disabled={busy || list.length < MIN} onClick={() => void save(list)}>
            {busy ? "Saving..." : list.length < MIN ? `Pick ${MIN - list.length} more` : "Continue"}
          </button>
          {!editing && (
            <button type="button" className="link-btn" disabled={busy} onClick={() => void save([])}>Skip for now</button>
          )}
        </div>
      </div>
    </div>
  );
}