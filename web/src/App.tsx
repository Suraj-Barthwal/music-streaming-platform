import { Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { AccountPage } from "./pages/Account";
import { AuthPage } from "./pages/Auth";
import { HomePage } from "./pages/Home";
import { LandingPage } from "./pages/Landing";
import { LikedPage } from "./pages/Liked";
import { OfflinePage } from "./pages/Offline";
import { InterestsPage } from "./pages/Interests";
import { PlaylistPage } from "./pages/Playlist";
import { SearchPage } from "./pages/Search";
import { SetupPage } from "./pages/Setup";
import { SpotifyPage } from "./pages/Spotify";
import { useAuth } from "./store/auth";

function Protected({ children }: { children: React.ReactNode }) {
  const user = useAuth((s) => s.user);
  const ready = useAuth((s) => s.ready);
  if (!ready) return null; // still reading the saved login
  if (!user) return <Navigate to="/welcome" replace />;
  if (user.setup !== "done") return <Navigate to="/setup" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/welcome" element={<LandingPage />} />
      <Route path="/login" element={<AuthPage />} />
      <Route path="/setup" element={<SetupPage />} />
      <Route element={<Protected><Layout /></Protected>}>
        <Route index element={<HomePage />} />
        <Route path="search" element={<SearchPage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="interests" element={<InterestsPage />} />
        <Route path="spotify" element={<SpotifyPage />} />
        <Route path="offline" element={<OfflinePage />} />
        <Route path="liked" element={<LikedPage />} />
        <Route path="playlist/:id" element={<PlaylistPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
