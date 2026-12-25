import { useLibrary } from "../store/library";

export function Toasts() {
  const toasts = useLibrary((s) => s.toasts);
  return <div className="toasts" role="status" aria-live="polite">{toasts.map((t) => <div key={t.id} className="toast">{t.text}</div>)}</div>;
}
