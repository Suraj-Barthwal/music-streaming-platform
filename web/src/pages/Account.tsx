import { Link } from "react-router-dom";
import { CrossfadeSetting } from "../components/CrossfadeSetting";
import { ThemePicker } from "../components/ThemePicker";
import { useLogout } from "../components/AccountMenu";
import { useAuth } from "../store/auth";
import { useLibrary } from "../store/library";

export function AccountPage() {
  const user = useAuth((s) => s.user);
  const { playlists, liked } = useLibrary();
  const logout = useLogout();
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
        <Link to="/onboarding?edit=1" className="acct-logout">Edit interests</Link>
        <button className="acct-logout" onClick={() => void logout()}>Log out</button>
      </div>
      <CrossfadeSetting />
      <ThemePicker />
    </section>
  );
}
