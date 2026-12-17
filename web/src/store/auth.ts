import { create } from "zustand";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";

export interface User {
  id: string;
  email: string;
  username: string;
  interests: string[];
  onboarded: boolean;
}
interface AuthState {
  user: User | null;
  accessToken: string | null;
  ready: boolean;
}

const toUser = (s: Session | null): User | null => {
  if (!s) return null;
  const m = (s.user.user_metadata ?? {}) as Record<string, unknown>;
  return {
    id: s.user.id,
    email: s.user.email ?? "",
    username: (m.username as string | undefined) ?? s.user.email?.split("@")[0] ?? "user",
    interests: Array.isArray(m.interests) ? (m.interests as string[]) : [],
    onboarded: m.onboarded === true,
  };
};

export const useAuth = create<AuthState>()(() => ({ user: null, accessToken: null, ready: false }));

const apply = (s: Session | null) =>
  useAuth.setState({ user: toUser(s), accessToken: s?.access_token ?? null, ready: true });

supabase.auth.getSession().then(({ data }) => apply(data.session));
supabase.auth.onAuthStateChange((_event, s) => apply(s));