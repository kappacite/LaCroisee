import type { ClientMessage, LobbyInfo, ServerMessage } from '@webgames/server';

type View = Extract<ServerMessage, { type: 'view' }>['view'];
export type ConnectionState = 'connecting' | 'open' | 'reconnecting' | 'closed';
type ErrorInfo = { code: string; message: string; detail?: unknown };
interface Events {
  state: ConnectionState;
  welcome: { code: string; seat: string };
  lobby: LobbyInfo;
  view: View;
  error: ErrorInfo;
  closed: { code: number; reason: string };
}
export interface GameConnection {
  readonly state: ConnectionState;
  on<E extends keyof Events>(ev: E, cb: (p: Events[E]) => void): () => void;
  start(): void;
  act(name: string, payload: unknown): void;
  close(): void;
}

export function openConnection(
  token: string,
  opts: { url?: string; WebSocketImpl?: typeof WebSocket; backoffMs?: number[]; setTimeout?: typeof setTimeout } = {},
): GameConnection {
  const url = opts.url ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  const WS = opts.WebSocketImpl ?? WebSocket;
  const backoff = opts.backoffMs ?? [500, 1000, 2000, 5000];
  const timer = opts.setTimeout ?? setTimeout;
  const subs = new Map<string, Set<(p: never) => void>>();
  let state: ConnectionState = 'connecting';
  let ws: WebSocket | undefined;
  let attempt = 0;
  let pending: ReturnType<typeof setTimeout> | undefined;
  let lastView: View | undefined;
  let dead = false;

  const emit = <E extends keyof Events>(ev: E, p: Events[E]) =>
    subs.get(ev)?.forEach((cb) => (cb as (p: Events[E]) => void)(p));
  const setState = (s: ConnectionState) => {
    if (s === state) return;
    state = s;
    emit('state', s);
  };
  const send = (m: ClientMessage) => ws?.send(JSON.stringify(m));
  const offline = () => emit('error', { code: 'OFFLINE', message: 'Hors ligne, nouvelle tentative en cours…' });

  function connect() {
    const sock = new WS(url);
    ws = sock;
    sock.onopen = () => {
      if (dead || sock !== ws) return;
      send({ v: 1, type: 'auth', token });
    };
    sock.onmessage = (e) => {
      if (dead || sock !== ws) return;
      let m: ServerMessage;
      try {
        m = JSON.parse(String(e.data)) as ServerMessage;
      } catch {
        return;
      }
      if (typeof m !== 'object' || m === null || m.v !== 1) return;
      if (m.type === 'welcome') {
        attempt = 0;
        setState('open');
        emit('welcome', { code: m.code, seat: m.seat });
      } else if (m.type === 'lobby' && m.lobby) emit('lobby', m.lobby);
      else if (m.type === 'view' && m.view !== undefined) {
        lastView = m.view;
        emit('view', m.view);
      } else if (m.type === 'error' && typeof m.code === 'string') {
        emit('error', { code: m.code, message: m.message, detail: m.detail });
      }
    };
    sock.onclose = (e) => {
      if (dead || sock !== ws) return;
      if (e.code === 4401 || e.code === 4400) {
        dead = true;
        setState('closed');
        emit(
          'error',
          e.code === 4401
            ? { code: 'AUTH_REJECTED', message: 'Session expirée ou invalide' }
            : { code: 'PROTOCOL', message: 'Erreur de protocole' },
        );
        emit('closed', { code: e.code, reason: e.reason });
        return;
      }
      setState('reconnecting');
      pending = timer(() => {
        pending = undefined;
        connect();
      }, backoff[Math.min(attempt++, backoff.length - 1)]);
    };
  }
  connect();

  return {
    get state() {
      return state;
    },
    on(ev, cb) {
      let set = subs.get(ev);
      if (!set) subs.set(ev, (set = new Set()));
      set.add(cb as (p: never) => void);
      if (ev === 'view' && lastView !== undefined) (cb as (p: View) => void)(lastView);
      return () => void set.delete(cb as (p: never) => void);
    },
    start() {
      if (dead) return;
      if (state === 'open') send({ v: 1, type: 'start' });
      else offline();
    },
    act(name, payload) {
      if (dead) return;
      if (state !== 'open') return offline();
      try {
        send({ v: 1, type: 'action', name, payload });
      } catch {
        emit('error', { code: 'ACTION_REJECTED', message: 'Action invalide' });
      }
    },
    close() {
      if (dead) return;
      dead = true;
      if (pending !== undefined) clearTimeout(pending);
      pending = undefined;
      ws?.close();
      setState('closed');
    },
  };
}
