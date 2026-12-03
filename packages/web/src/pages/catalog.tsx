import { useEffect, useRef, useState } from 'react';
import { api, type CatalogEntry } from '../api';
import { navigate } from '../router';
import { normalizeCode, saveSession } from '../session';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { CodeTiles } from '../ui/code-tiles';
import { NameForm } from '../ui/name-form';
import { errorMessage } from '../ui/toast';

const gameColor = (i: number) => `var(--wg-game-${(i % 4) + 1})`;

function players({ min, max }: CatalogEntry['players']) {
  return min === max ? `${min} joueurs` : `${min}–${max} joueurs`;
}

function GameCard({ game, index, onCreate }: { game: CatalogEntry; index: number; onCreate: () => void }) {
  const [broken, setBroken] = useState(false);
  return (
    <Card className="game-card">
      {broken || !game.thumbnailUrl ? (
        <div className="game-thumb" style={{ background: gameColor(index) }} />
      ) : (
        <img className="game-thumb" src={game.thumbnailUrl} alt="" onError={() => setBroken(true)} />
      )}
      <div className="game-card__body">
        <h2>{game.name}</h2>
        <p className="muted">
          {players(game.players)}
          {game.durationMinutes !== undefined && ` · ${game.durationMinutes} min`}
        </p>
        <Button type="button" onClick={onCreate} aria-label={`Créer un salon de ${game.name}`}>
          Créer un salon
        </Button>
      </div>
    </Card>
  );
}

function NameDialog({ game, onClose }: { game: CatalogEntry; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    // jsdom n'implémente pas showModal
    if (typeof d.showModal === 'function') d.showModal();
    else d.setAttribute('open', '');
  }, []);
  // close() natif : le navigateur rend le focus au bouton qui a ouvert le dialogue.
  function cancel() {
    const d = ref.current;
    if (d && typeof d.close === 'function') d.close();
    onClose();
  }
  async function create(name: string) {
    const r = await api.createRoom(game.id, name);
    saveSession(r.code, { token: r.token, seat: r.seat });
    navigate(`/r/${r.code}`);
  }
  return (
    <dialog ref={ref} className="wg-card name-dialog" aria-label={`Nouveau salon de ${game.name}`} onClose={onClose}>
      <h2>Nouveau salon de {game.name}</h2>
      <NameForm submitLabel="Créer le salon" onSubmit={create} onCancel={cancel} />
    </dialog>
  );
}

function JoinByCode() {
  const [value, setValue] = useState('');
  const code = normalizeCode(value);
  return (
    <form
      className="wg-card join-code"
      onSubmit={(e) => {
        e.preventDefault();
        if (code) navigate(`/r/${encodeURIComponent(code)}`);
      }}
    >
      <label htmlFor="join-code">Rejoindre avec un code</label>
      <div className="join-code__row">
        <span className="code-entry">
          <CodeTiles code={code} />
          <input
            id="join-code"
            value={value}
            maxLength={12}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            onChange={(e) => setValue(e.target.value)}
          />
        </span>
        <Button type="submit">Rejoindre</Button>
      </div>
    </form>
  );
}

export function CatalogPage() {
  const [games, setGames] = useState<CatalogEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState<CatalogEntry | null>(null);

  function load() {
    setError(null);
    setGames(null);
    api.catalog().then(
      (list) => (Array.isArray(list) ? setGames(list) : setError('Le catalogue reçu est illisible.')),
      (e: unknown) => setError(errorMessage(e)),
    );
  }
  useEffect(load, []);

  return (
    <>
      <section className="catalog-hero">
        <div>
          <h1>À quoi on joue ce soir ?</h1>
          <p className="muted">Choisis un jeu pour créer un salon, puis envoie le code à tes amis.</p>
        </div>
        <JoinByCode />
      </section>
      {error && (
        <div className="catalog-error">
          <p role="alert">{error}</p>
          <Button type="button" variant="ghost" onClick={load}>
            Réessayer
          </Button>
        </div>
      )}
      {!error && games === null && <p className="muted">Chargement…</p>}
      {games?.length === 0 && <p className="muted">Aucun jeu installé pour l'instant.</p>}
      {games && games.length > 0 && (
        <section className="game-grid" aria-label="Jeux disponibles">
          {games.map((g, i) => (
            <GameCard key={`${g.id}/${g.version}`} game={g} index={i} onCreate={() => setCreating(g)} />
          ))}
        </section>
      )}
      {creating && <NameDialog game={creating} onClose={() => setCreating(null)} />}
    </>
  );
}
