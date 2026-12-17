import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useAuth } from "../store/auth";
import { useLibrary } from "../store/library";
import { usePlayer } from "../store/player";
import "./island.css";

export function useLogout() {
  const reset = useLibrary((s) => s.reset);
  return async () => {
    usePlayer.getState().stop();
    reset();
    await supabase.auth.signOut();
  };
}

export function AccountMenu() {
  const user = useAuth((s) => s.user);
  const logout = useLogout();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div className="acct" ref={ref}>
      <button className="acct-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="avatar" aria-hidden="true">{user?.username?.[0]?.toUpperCase()}</span>
        <span className="user-name">{user?.username}</span>
      </button>
      {open && (
        <div className="acct-menu" role="menu">
          <div className="acct-id"><strong>{user?.username}</strong><span>{user?.email}</span></div>
          <Link to="/account" role="menuitem" onClick={() => setOpen(false)}>Account</Link>
          <button role="menuitem" onClick={() => void logout()}>Log out</button>
        </div>
      )}
    </div>
  );
}
