import { Link } from "react-router-dom";
import { CrossfadeSetting } from "../components/CrossfadeSetting";
import { EngineSetting } from "../components/EngineSetting";
import { ThemePicker } from "../components/ThemePicker";
import { useLogout } from "../components/AccountMenu";
import { find } from "../lib/tastes";
import { useAuth } from "../store/auth";
import { useImporter } from "../store/importer";
import { useLibrary } from "../store/library";
import "./setup.css";

export function AccountPage() {
  const user = useAuth((s) => s.user);
  const { playlists, liked } = useLibrary();
  const logout = useLogout();
  const names = (user?.interests ?? []).flatMap((id) => find(id)?.name ?? []);
  const importing = useImporter((s) => s.job !== null);
  return (
    <section className="account">
      <h1 className="page-title">Account</h1>
      <div className="acct-card">
        <span className="avatar big" aria-hidden="true">{user?.username?.[0]?.toUpperCase()}</span>
        <dl>
          <dt>Username</dt><dd>{user?.username}</dd>
          <dt>Email</dt><dd>{user?.email}</dd>
          <dt>Playlists</dt><dd>{playlists.length}</dd>
          <dt>Liked songs</dt><dd>{liked.size}</dd>
        </dl>
        <button className="acct-logout" onClick={() => void logout()}>Log out</button>
      </div>
      <div className="acct-panel">
        <h2>Interests</h2>
        <p>{names.length ? names.slice(0, 12).join(", ") + (names.length > 12 ? " and more" : "") : "Pick what you like, and Home follows your taste."}</p>
        <Link to="/interests" className="acct-logout">Edit interests</Link>
      </div>
      <div className="acct-panel">
        <h2>Move from Spotify</h2>
        <p>Bring your playlists and Liked Songs with you.</p>
        <Link to="/spotify" className="acct-logout">{importing ? "Open the import" : "Import from Spotify"}</Link>
      </div>
      <CrossfadeSetting />
      <EngineSetting />
      <ThemePicker />
    </section>
  );
}
