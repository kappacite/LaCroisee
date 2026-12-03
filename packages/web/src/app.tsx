import { useState } from 'react';
import { CatalogPage } from './pages/catalog';
import { RoomPage } from './pages/room';
import { navigate, useRoute } from './router';
import { setThemePreference } from './theme';

function Logo() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
      <rect x="1" y="1" width="12" height="12" rx="3" fill="#E5484D" />
      <rect x="15" y="1" width="12" height="12" rx="3" fill="#2F6FEB" />
      <rect x="1" y="15" width="12" height="12" rx="3" fill="#F2B705" />
      <rect x="15" y="15" width="12" height="12" rx="3" fill="#1F9D55" />
    </svg>
  );
}

export function Link({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <a
      href={to}
      onClick={(e) => {
        e.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}

type ThemePref = 'system' | 'light' | 'dark';
const NEXT_THEME: Record<ThemePref, ThemePref> = { system: 'light', light: 'dark', dark: 'system' };
const THEME_LABEL: Record<ThemePref, string> = { system: 'système', light: 'clair', dark: 'sombre' };

function ThemeToggle() {
  const [pref, setPref] = useState<ThemePref>(() => {
    const t = document.documentElement.dataset.theme;
    return t === 'light' || t === 'dark' ? t : 'system';
  });
  return (
    <button
      type="button"
      className="wg-btn wg-btn--ghost"
      aria-label={`Changer de thème (actuellement : ${THEME_LABEL[pref]})`}
      onClick={() => {
        const next = NEXT_THEME[pref];
        setThemePreference(next);
        setPref(next);
      }}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
      </svg>
      Thème
    </button>
  );
}

export function App() {
  const route = useRoute();
  return (
    <>
      <header className="site-header">
        <Link to="/">
          <Logo /> <span>La Croisée</span>
        </Link>
        <ThemeToggle />
      </header>
      <main className="site-main">
        {route.name === 'catalog' && <CatalogPage />}
        {route.name === 'room' && <RoomPage key={route.code} code={route.code} />}
        {route.name === 'admin' && <h1>Administration</h1>}
        {route.name === 'notFound' && (
          <>
            <h1>Page introuvable</h1>
            <Link to="/">Retour à l’accueil</Link>
          </>
        )}
      </main>
    </>
  );
}
