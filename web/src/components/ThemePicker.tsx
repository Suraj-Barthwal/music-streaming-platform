import { THEMES, useTheme } from "../store/theme";
import "./theme-picker.css";

export function ThemePicker() {
  const theme = useTheme((s) => s.theme);
  const setTheme = useTheme((s) => s.setTheme);
  return (
    <section className="theme-picker">
      <h2>Theme</h2>
      <div className="theme-grid" role="radiogroup" aria-label="Theme">
        {THEMES.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={theme === t.id} className={`theme-tile ${theme === t.id ? "on" : ""}`} onClick={() => setTheme(t.id)}>
            <span className="theme-swatch" style={{ background: t.swatch.bg }}>
              <i style={{ background: t.swatch.panel }} />
              <i style={{ background: t.swatch.accent }} />
            </span>
            <span className="theme-name">{t.name}</span>
            <span className="theme-blurb">{t.blurb}</span>
          </button>
        ))}
      </div>
      <p className="theme-more">More themes coming soon...</p>
    </section>
  );
}