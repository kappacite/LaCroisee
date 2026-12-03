import { navigate, useRoute } from './router';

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

export function App() {
  const route = useRoute();
  return (
    <>
      <header className="site-header">
        <Link to="/">
          <Logo /> <span>La Croisée</span>
        </Link>
      </header>
      <main className="site-main">
        {route.name === 'catalog' && <h1>Catalogue</h1>}
        {route.name === 'room' && <h1>Salon {route.code}</h1>}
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
