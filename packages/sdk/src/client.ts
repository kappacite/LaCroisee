import type { PlayerId, PlayerView } from '@webgames/engine';
import { isHostToFrame, type FrameToHost, type PlayerInfo, type Theme } from './bridge.js';

export interface GameClient<V = unknown> {
  readonly me: PlayerId | null;
  /** Nicknames; [] before init. */
  readonly players: readonly PlayerInfo[];
  /** Nickname, or `Joueur N` when unknown. */
  nameOf(id: PlayerId): string;
  /** Replays the last known view. */
  onView(cb: (view: PlayerView<V>, me: PlayerId) => void): () => void;
  onError(cb: (e: { code: string; message: string; detail?: unknown }) => void): () => void;
  act(name: string, payload?: unknown): void;
}

type ErrInfo = { code: string; message: string; detail?: unknown };
const MAX_QUEUE = 100;
const instances = new WeakMap<Window, GameClient<never>>();

export function connect<V = unknown>(opts: { win?: Window; parent?: Window } = {}): GameClient<V> {
  const win = opts.win ?? window;
  const cached = instances.get(win);
  if (cached) return cached as GameClient<V>;
  const parent = opts.parent ?? win.parent;

  let me: PlayerId | null = null;
  let last: PlayerView<V> | null = null;
  let players: readonly PlayerInfo[] = [];
  const queue: FrameToHost[] = [];
  const viewCbs = new Set<(v: PlayerView<V>, me: PlayerId) => void>();
  const errCbs = new Set<(e: ErrInfo) => void>();
  // '*': the iframe cannot know the host origin; nothing secret flows this way.
  const post = (m: FrameToHost) => parent.postMessage(m, '*');
  const setTheme = (t: Theme) => {
    win.document.documentElement.dataset.theme = t;
  };

  win.addEventListener('message', (ev) => {
    const e = ev as MessageEvent;
    if (e.source !== parent || !isHostToFrame(e.data)) return;
    const m = e.data;
    switch (m.type) {
      case 'init':
        me = m.me;
        players = m.players ?? [];
        setTheme(m.theme);
        for (const q of queue.splice(0)) post(q);
        if (last) for (const cb of [...viewCbs]) cb(last, m.me);
        break;
      case 'theme':
        setTheme(m.theme);
        break;
      case 'view':
        last = m.view as PlayerView<V>;
        if (me !== null) for (const cb of [...viewCbs]) cb(last, me);
        break;
      case 'error': {
        const { code, detail } = m;
        const d = detail as { code?: unknown; message?: unknown } | null;
        const message = d?.code === 'INVALID_MOVE' && typeof d.message === 'string' ? d.message : m.message;
        for (const cb of [...errCbs]) cb({ code, message, detail });
        break;
      }
    }
  });

  const client: GameClient<V> = {
    get me() {
      return me;
    },
    get players() {
      return players;
    },
    nameOf(id) {
      return players.find((p) => p.id === id)?.name ?? `Joueur ${Number(id) + 1}`;
    },
    onView(cb) {
      viewCbs.add(cb);
      if (last && me !== null) cb(last, me);
      return () => viewCbs.delete(cb);
    },
    onError(cb) {
      errCbs.add(cb);
      return () => errCbs.delete(cb);
    },
    act(name, payload) {
      const m: FrameToHost = { wg: 1, type: 'act', name, payload };
      if (me !== null) return post(m);
      queue.push(m);
      if (queue.length > MAX_QUEUE) queue.shift();
    },
  };
  instances.set(win, client as GameClient<never>);
  post({ wg: 1, type: 'ready' });
  return client;
}
