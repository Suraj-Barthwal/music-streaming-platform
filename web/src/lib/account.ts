import { toIds } from "./tastes";

/**
 * What the account itself remembers, in Supabase's user_metadata. The Android app reads and writes the same data:
 * - `interests`: ids such as "hindi". The older web app saved names such as "Hindi"; those are still understood.
 * - `setup`: "interests", "spotify" or "done". The older web app saved `onboarded: true` instead. Both are kept in step.
 */
export type Setup = "interests" | "spotify" | "done";
const STEPS: Setup[] = ["interests", "spotify", "done"];

export const later = (a: Setup, b: Setup): Setup => (STEPS.indexOf(a) >= STEPS.indexOf(b) ? a : b);

export interface Profile {
  interests: string[];
  setup: Setup;
}

export function readProfile(meta: Record<string, unknown> | undefined | null): Profile {
  const m = meta ?? {};
  const saved = STEPS.find((s) => s === String(m.setup ?? "").toLowerCase());
  // Accounts from before there was a setup have neither value. They have long been in use, so they never see it.
  const setup: Setup = m.onboarded === true ? "done" : saved ?? (m.onboarded === false ? "interests" : "done");
  return { interests: toIds(m.interests), setup };
}

export const setupFields = (setup: Setup) => ({ setup, onboarded: setup === "done" });
export const newAccount = (username: string) => ({ username, ...setupFields("interests") });

/** What to write so that both apps, and older versions of this one, see the same thing. Null when nothing needs writing. */
export function repair(meta: Record<string, unknown> | undefined | null): Record<string, unknown> | null {
  const m = meta ?? {};
  const p = readProfile(m);
  const fix: Record<string, unknown> = {};
  if (Array.isArray(m.interests) && JSON.stringify(m.interests) !== JSON.stringify(p.interests)) fix.interests = p.interests;
  if (m.setup !== p.setup || m.onboarded !== (p.setup === "done")) Object.assign(fix, setupFields(p.setup));
  return Object.keys(fix).length ? fix : null;
}
