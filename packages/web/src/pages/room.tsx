import { useEffect, useMemo, useRef, useState } from 'react';
import type { LobbyInfo } from '@webgames/server';
import type { PlayerInfo } from '@webgames/sdk/bridge';
import { api } from '../api';
import { openConnection, type ConnectionState, type GameConnection } from '../connection';
import { PluginFrame } from '../plugin-frame';
import { clearSession, loadSession, saveSession, type Session } from '../session';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { CodeTiles } from '../ui/code-tiles';
import { NameForm } from '../ui/name-form';
import { Link } from '../ui/link';
import { useToast } from '../ui/toast';

/** `pack` impose entry.ui === 'client/index.html'. */
const PLUGIN_ENTRY = 'client/index.html';

const STATE_LABEL: Record<ConnectionState, string> = {
  connecting: 'Connexion…',
  open: 'Connecté',
  reconnecting: 'Reconnexion…',
  closed: 'Déconnecté',
};

function ReconnectBanner({ state }: { state: ConnectionState }) {
  return state === 'reconnecting' ? (
    <div role="status" className="reconnect-banner">
      Reconnexion…
    </div>
  ) : null;
}

function JoinForm({ code, onJoined }: { code: string; onJoined: (s: Session) => void }) {
  async function join(name: string) {
    const s = await api.joinRoom(code, name);
    saveSession(code, s);
    onJoined(s);
  }
  return (
    <section className="room-join">
      <h1>Rejoindre le salon</h1>
      <CodeTiles code={code} big />
      <p className="muted">Salon {code}</p>
      <Card className="room-join__card">
        <NameForm submitLabel="Rejoindre le salon" onSubmit={join} />
      </Card>
    </section>
  );
}

// Ref callback stable (module) : React ne l'appelle qu'au montage, la sélection n'est pas refaite à chaque rendu.
const selectOnce = (el: HTMLInputElement | null) => el?.select();

function Lobby(props: { lobby: LobbyInfo; me: string; conn: GameConnection; toast: (m: string) => void }) {
  const { lobby, me, conn, toast } = props;
  const [manualLink, setManualLink] = useState(false);
  const link = `${location.origin}/r/${lobby.code}`;
  const isHost = lobby.players.some((p) => p.seat === me && p.isHost);

  function copy() {
    const fallback = () => {
      setManualLink(true);
      toast('Copie le lien sélectionné.');
    };
    if (!navigator.clipboard) return fallback();
    navigator.clipboard.writeText(link).then(() => toast('Lien copié'), fallback);
  }

  return (
    <div className="lobby">
      <section className="lobby__intro">
        <h1>Salon de {lobby.plugin.name}</h1>
        <p className="muted">Envoie ce code à tes amis. La partie commence quand l'hôte la lance.</p>
        <p className="visually-hidden">Code du salon : {lobby.code}</p>
        <CodeTiles code={lobby.code} big />
        <div>
          <Button type="button" variant="ghost" onClick={copy}>
            Copier le lien
          </Button>
        </div>
        {manualLink && (
          <input className="lobby__link" readOnly value={link} aria-label="Lien du salon" ref={selectOnce} />
        )}
      </section>
      <Card className="lobby__players">
        <div className="lobby__players-head">
          <h2>Joueurs</h2>
          <span className="muted">
            {lobby.players.length} sur {lobby.max}
          </span>
        </div>
        <ul>
          {lobby.players.map((p, i) => (
            <li key={p.seat} className={p.seat === me ? 'is-me' : undefined}>
              <span className="pawn" style={{ background: `var(--wg-game-${(i % 4) + 1})` }} aria-hidden="true">
                {p.name.charAt(0).toUpperCase()}
              </span>
              <span className="lobby__name">
                {p.name}
                {p.seat === me && ' (toi)'}
              </span>
              {p.isHost && <span className="wg-badge">hôte</span>}
            </li>
          ))}
        </ul>
        {isHost ? (
          <>
            <Button type="button" disabled={lobby.players.length < lobby.min} onClick={() => conn.start()}>
              Lancer la partie
            </Button>
            {lobby.players.length < lobby.min && (
              <p className="muted">Il faut au moins {lobby.min} joueurs.</p>
            )}
          </>
        ) : (
          <p className="muted">En attente de l'hôte…</p>
        )}
      </Card>
    </div>
  );
}

export function RoomPage({ code }: { code: string }) {
  const [session, setSession] = useState(() => loadSession(code));
  const [conn, setConn] = useState<GameConnection | null>(null);
  const [state, setState] = useState<ConnectionState>('connecting');
  const [lobby, setLobby] = useState<LobbyInfo | null>(null);
  const [hasView, setHasView] = useState(false);
  const [toastNode, toast] = useToast();
  const token = session?.token;
  const inGame = useRef(false); // PluginFrame affiché : il relaie OFFLINE au jeu
  inGame.current = !!lobby && (lobby.status !== 'lobby' || hasView);

  // Une seule connexion par (salon, jeton) : PluginFrame perd sa poignée de main si elle change.
  useEffect(() => {
    if (!token) return;
    const c = openConnection(token);
    setConn(c);
    setState(c.state);
    const offs = [
      c.on('state', setState),
      c.on('lobby', setLobby),
      c.on('view', () => setHasView(true)),
      c.on('error', (e) => {
        if (e.code === 'AUTH_REJECTED') {
          clearSession(code);
          c.close();
          setSession(null);
          toast('Ta session a expiré, rejoins le salon.');
        } else if (e.code !== 'ACTION_REJECTED' && !(e.code === 'OFFLINE' && inGame.current)) toast(e.message); // relayés au jeu
      }),
    ];
    return () => {
      offs.forEach((off) => off());
      c.close();
      setConn(null);
      setLobby(null);
      setHasView(false);
    };
  }, [code, token, toast]);

  // Référence stable tant que les pseudos ne changent pas : évite de renvoyer `init` à chaque message lobby.
  const playersKey = JSON.stringify(lobby?.players.map((p) => [p.seat, p.name]) ?? []);
  const players = useMemo<PlayerInfo[]>(
    () => (JSON.parse(playersKey) as [string, string][]).map(([id, name]) => ({ id, name })),
    [playersKey],
  );

  let body: React.ReactNode;
  if (!session) body = <JoinForm code={code} onJoined={setSession} />;
  else if (!conn || !lobby) body = <p className="muted">Connexion au salon…</p>;
  else if (lobby.status !== 'lobby' || hasView) {
    return (
      <div className="game-page">
        <header className="game-bar">
          <strong className="game-bar__name">{lobby.plugin.name}</strong>
          <span className="muted game-bar__code">Salon {lobby.code}</span>
          <span className="game-bar__state">
            <span className={`dot dot--${state}`} aria-hidden="true" />
            {STATE_LABEL[state]}
          </span>
          <Link to="/" className="game-bar__quit">
            Quitter
          </Link>
        </header>
        <ReconnectBanner state={state} />
        <PluginFrame
          pluginId={lobby.plugin.id}
          version={lobby.plugin.version}
          entry={PLUGIN_ENTRY}
          me={session.seat}
          players={players}
          connection={conn}
        />
        {toastNode}
      </div>
    );
  } else body = <Lobby lobby={lobby} me={session.seat} conn={conn} toast={toast} />;

  return (
    <>
      <ReconnectBanner state={session ? state : 'open'} />
      {body}
      {toastNode}
    </>
  );
}
