import { create } from "zustand";
import type { AuthChangeEvent, Session, User as Account } from "@supabase/supabase-js";
import { later, readProfile, repair, Setup, setupFields } from "../lib/account";
import { supabase } from "../lib/supabase";

export interface User {
  id: string;
  email: string;
  username: string;
  /** Interest ids, see lib/tastes.ts. */
  interests: string[];
  setup: Setup;
}
interface AuthState {
  user: User | null;
  accessToken: string | null;
  ready: boolean;
}

export const useAuth = create<AuthState>()(() => ({ user: null, accessToken: null, ready: false }));

// ---- Kept on this computer ----

const read = <T,>(key: string): T | null => {
  try { return JSON.parse(localStorage.getItem(key) ?? "null") as T | null; } catch { return null; }
};
const write = (key: string, value: unknown) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* storage unavailable */ }
};
const LAST = "hs-last-user";
/** Changes that have not reached the account yet, for example without internet. */
type Changes = { interests?: string[]; setup?: Setup };
const changesKey = (id: string) => `hs-changes:${id}`;
const draftKey = (id: string) => `hs-draft:${id}`;

/** Picks that were not saved yet, so closing the app halfway through the setup does not lose them. */
export const interestsDraft = {
  get: (id: string) => read<string[]>(draftKey(id)),
  set: (id: string, picks: string[] | null) => write(draftKey(id), picks),
};

// ---- The account ----

function toUser(a: Account): User {
  const m = (a.user_metadata ?? {}) as Record<string, unknown>;
  const saved = readProfile(m);
  const mine = read<Changes>(changesKey(a.id));
  return {
    id: a.id,
    email: a.email ?? "",
    username: (m.username as string | undefined) ?? a.email?.split("@")[0] ?? "user",
    interests: mine?.interests ?? saved.interests,
    setup: mine?.setup ? later(mine.setup, saved.setup) : saved.setup,
  };
}

const show = (user: User | null) => {
  const old = useAuth.getState().user;
  // The same details again: keep the object, so that nothing on screen starts over.
  if (JSON.stringify(old) !== JSON.stringify(user)) useAuth.setState({ user });
  write(LAST, user);
};

let freshFor = "";
function apply(event: AuthChangeEvent | "START", s: Session | null) {
  if (!s) {
    // Without internet an expired login cannot be renewed, but it is still there: stay logged in with what is on this computer.
    const last = event !== "SIGNED_OUT" && Object.keys(localStorage).some((k) => /^sb-.+-auth-token$/.test(k)) ? read<User>(LAST) : null;
    useAuth.setState({ accessToken: null, ready: true });
    freshFor = "";
    if (last) useAuth.setState({ user: last });
    else show(null);
    return;
  }
  show(toUser(s.user));
  useAuth.setState({ accessToken: s.access_token, ready: true });
  if (freshFor !== s.user.id) {
    freshFor = s.user.id;
    setTimeout(() => void syncAccount(), 0); // not inside this callback: Supabase holds a lock during it
  }
}

/**
 * Reads the account afresh, because the phone may have changed it, then sends what this computer still has to add and
 * brings both apps' ways of saving it into step.
 */
let syncing: Promise<boolean> = Promise.resolve(true);
export function syncAccount(): Promise<boolean> {
  return (syncing = syncing.then(async () => {
    const id = useAuth.getState().user?.id;
    if (!id) return false;
    const { data, error } = await supabase.auth.getUser();
    if (error || data.user?.id !== id) return false;
    const mine = read<Changes>(changesKey(id));
    const saved = readProfile(data.user.user_metadata);
    const send = {
      ...repair(data.user.user_metadata),
      ...(mine?.interests ? { interests: mine.interests } : {}),
      ...(mine?.setup && later(mine.setup, saved.setup) !== saved.setup ? setupFields(mine.setup) : {}),
    };
    let account = data.user;
    if (Object.keys(send).length) {
      const r = await supabase.auth.updateUser({ data: send });
      if (r.error || !r.data.user) return false;
      account = r.data.user;
    }
    // Unless something was changed again while this was on its way.
    if (JSON.stringify(read(changesKey(id))) === JSON.stringify(mine)) write(changesKey(id), null);
    if (useAuth.getState().user?.id === id) show(toUser(account));
    return true;
  }).catch(() => false));
}

/** Saves picks, the setup step, or both. Takes effect at once; false means it is only on this computer so far. */
export async function saveProfile(change: Changes): Promise<boolean> {
  const user = useAuth.getState().user;
  if (!user) return false;
  write(changesKey(user.id), { ...read<Changes>(changesKey(user.id)), ...change });
  if (change.interests) interestsDraft.set(user.id, null);
  show({ ...user, interests: change.interests ?? user.interests, setup: change.setup ? later(change.setup, user.setup) : user.setup });
  return syncAccount();
}

supabase.auth.onAuthStateChange((event, s) => apply(event, s));
supabase.auth.getSession().then(({ data }) => { if (!useAuth.getState().ready) apply("START", data.session); });
window.addEventListener("online", () => void syncAccount());

/** Supabase's messages in plain words. */
export function authMessage(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  if (/invalid login credentials/i.test(text)) return "Wrong email or password.";
  if (/expired|invalid.*(otp|token)|token.*invalid/i.test(text)) return "That code is wrong or has expired. Check it, or ask for a new one.";
  if (/already registered|already exists/i.test(text)) return "This email is already registered. Try logging in.";
  if (/rate limit|too many|security purposes/i.test(text)) return "Too many tries. Wait a minute and try again.";
  if (/failed to fetch|network|load failed|timeout/i.test(text)) return "Can't reach the server. Check your internet connection.";
  return text;
}
