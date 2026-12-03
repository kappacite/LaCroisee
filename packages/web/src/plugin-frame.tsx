import { useEffect, useRef } from 'react';
import { isFrameToHost, type HostToFrame, type PlayerInfo } from '@webgames/sdk/bridge';
import type { GameConnection } from './connection';
import { currentTheme, onThemeChange } from './theme';

const MAX_ACTS = 20;
const WINDOW_MS = 1000;
const RELAYED_ERRORS = new Set(['ACTION_REJECTED', 'OFFLINE']);

export function PluginFrame(props: {
  pluginId: string;
  version: string;
  entry: string;
  me: string;
  players: PlayerInfo[];
  connection: GameConnection;
}) {
  const { pluginId, version, entry, me, players, connection } = props;
  const ref = useRef<HTMLIFrameElement>(null);
  // Les pseudos changent sans remonter l'iframe : ref + renvoi d'init si déjà prêt.
  const playersRef = useRef(players);
  const resendInit = useRef<(() => void) | null>(null);

  useEffect(() => {
    playersRef.current = players;
    resendInit.current?.();
  }, [players]);

  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    let ready = false;
    let lastView: unknown;
    let hasView = false;
    let acts: number[] = [];
    const post = (m: HostToFrame) => frame.contentWindow?.postMessage(m, '*');
    const postView = (view: unknown) => post({ wg: 1, type: 'view', view: view as never });
    const postInit = () => post({ wg: 1, type: 'init', me, theme: currentTheme(), players: playersRef.current });
    resendInit.current = () => ready && postInit();

    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow || !isFrameToHost(e.data)) return;
      const m = e.data;
      if (m.type === 'ready') {
        ready = true;
        postInit();
        if (hasView) postView(lastView);
      } else {
        const now = performance.now();
        acts = acts.filter((t) => now - t < WINDOW_MS);
        if (acts.length >= MAX_ACTS) return;
        acts.push(now);
        connection.act(m.name, m.payload);
      }
    };
    window.addEventListener('message', onMessage);
    const offs = [
      connection.on('view', (view) => {
        lastView = view;
        hasView = true;
        if (ready) postView(view);
      }),
      connection.on('error', (err) => {
        if (!ready || !RELAYED_ERRORS.has(err.code)) return;
        post({ wg: 1, type: 'error', code: err.code, message: err.message, detail: err.detail });
      }),
      onThemeChange((theme) => ready && post({ wg: 1, type: 'theme', theme })),
    ];
    return () => {
      resendInit.current = null;
      window.removeEventListener('message', onMessage);
      offs.forEach((off) => off());
    };
  }, [pluginId, version, entry, me, connection]);

  return (
    <iframe
      key={`${pluginId}/${version}/${entry}`}
      ref={ref}
      className="plugin-frame"
      sandbox="allow-scripts"
      src={`/plugins/${pluginId}/${version}/${entry}`}
      title="Jeu"
    />
  );
}
