import type http from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import type { ServerConfig } from '../config.js';
import { LIMITS } from '../limits.js';
import { RoomError, type RoomErrorCode, type RoomService } from '../rooms/rooms.js';
import { parseClientMessage, type ServerMessage } from './protocol.js';

export interface WsDeps {
  rooms: RoomService;
  config: ServerConfig;
  log?: (msg: string, detail?: unknown) => void;
  authTimeoutMs?: number;
  pingIntervalMs?: number;
}

/** Fixed client-facing texts: RoomError.message may carry internals and is never sent. */
const MESSAGES: Record<RoomErrorCode, string> = {
  INVALID_NAME: 'Pseudo invalide.',
  BAD_TOKEN: 'Jeton invalide.',
  NOT_HOST: "Seul l'hôte peut faire cela.",
  NO_SUCH_PLUGIN: 'Jeu introuvable.',
  NO_SUCH_ROOM: 'Salon introuvable.',
  ROOM_FULL: 'Le salon est complet.',
  ALREADY_STARTED: 'La partie a déjà commencé.',
  NOT_ENOUGH_PLAYERS: 'Pas assez de joueurs.',
  NOT_STARTED: "La partie n'a pas commencé.",
  ACTION_REJECTED: 'Action refusée.',
  RULES_UNAVAILABLE: 'Les règles du jeu sont indisponibles.',
};

export function attachWebSocket(server: http.Server, deps: WsDeps): { close(): Promise<void> } {
  const { rooms, config } = deps;
  const log = deps.log ?? ((m, d) => console.error(m, d));
  const authTimeoutMs = deps.authTimeoutMs ?? 10_000;
  const wss = new WebSocketServer({ noServer: true, maxPayload: LIMITS.wsMaxPayload });
  const allowed = new Set(config.allowedOrigins);
  const alive = new Set<WebSocket>();

  const reject = (socket: Duplex, status: string) => {
    socket.on('error', () => {});
    socket.write(`HTTP/1.1 ${status}\r\n\r\n`);
    socket.destroy();
  };
  const originOk = (o: string | undefined): boolean => {
    if (!o) return false;
    try {
      return allowed.has(new URL(o).origin);
    } catch {
      return false;
    }
  };

  const onUpgrade = (req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    let path: string;
    try {
      path = new URL(req.url ?? '/', 'http://x').pathname;
    } catch {
      return reject(socket, '404 Not Found');
    }
    if (path !== '/ws') return reject(socket, '404 Not Found');
    if (!originOk(req.headers.origin)) return reject(socket, '403 Forbidden');
    wss.handleUpgrade(req, socket, head, (ws) => connection(ws));
  };
  server.on('upgrade', onUpgrade);

  function connection(ws: WebSocket): void {
    alive.add(ws);
    ws.on('pong', () => alive.add(ws));
    let seat: string | null = null;
    let token: string | null = null;
    let unsub: (() => void) | null = null;
    let lastSeq = -1;
    let tokens: number = LIMITS.wsBurst;
    let last = Date.now();

    const send = (m: ServerMessage) => {
      if (ws.readyState !== ws.OPEN) return;
      try {
        ws.send(JSON.stringify(m));
      } catch (e) {
        log('ws: send failed', e);
      }
    };
    const sendView = (view: { seq: number }) => {
      if (view.seq < lastSeq) return; // stale (arrived out of order during auth)
      lastSeq = view.seq;
      send({ v: 1, type: 'view', view: view as never });
    };
    const fail = (code: string, message: string, detail?: unknown) =>
      send({ v: 1, type: 'error', code, message, ...(detail === undefined ? {} : { detail }) });
    const closeWith = (c: number, reason: string) => {
      try {
        ws.close(c, reason);
      } catch {
        ws.terminate();
      }
    };
    const failure = (e: unknown) => {
      if (e instanceof RoomError) {
        fail(e.code, MESSAGES[e.code], e.code === 'ACTION_REJECTED' ? e.detail : undefined);
      } else {
        log('ws: erreur interne', e);
        fail('INTERNAL', 'Erreur interne.');
      }
    };

    const authTimer = setTimeout(() => {
      if (!token) closeWith(4401, 'auth timeout');
    }, authTimeoutMs);
    ws.on('close', () => {
      clearTimeout(authTimer);
      alive.delete(ws);
      unsub?.();
    });
    ws.on('error', (e) => log('ws: socket error', e));

    async function handle(raw: string): Promise<void> {
      const msg = parseClientMessage(raw);
      if ('error' in msg) {
        if (msg.error === 'PROTOCOL_VERSION') {
          fail('PROTOCOL_VERSION', 'Version de protocole non prise en charge.');
          return closeWith(4400, 'protocol version');
        }
        return fail('BAD_MESSAGE', 'Message invalide.');
      }
      if (msg.type === 'auth') {
        if (token) return fail('ALREADY_AUTHENTICATED', 'Déjà authentifié.');
        let who: { code: string; seat: string };
        try {
          who = rooms.authenticate(msg.token);
        } catch (e) {
          failure(e);
          return closeWith(4401, 'bad token');
        }
        token = msg.token;
        seat = who.seat;
        clearTimeout(authTimer);
        // subscribe BEFORE reading the current view: a duplicate is harmless, a missed view is not
        unsub = rooms.subscribe(who.code, (e) => {
          if (e.type === 'lobby') send({ v: 1, type: 'lobby', lobby: e.lobby });
          else {
            const mine = seat === null ? undefined : e.views[seat];
            if (mine) sendView(mine);
          }
        });
        send({ v: 1, type: 'welcome', code: who.code, seat: who.seat });
        send({ v: 1, type: 'lobby', lobby: rooms.lobby(who.code) });
        const v = await rooms.viewFor(msg.token);
        if (v) sendView(v);
        return;
      }
      if (!token) {
        fail('NOT_AUTHENTICATED', 'Authentification requise.');
        return closeWith(4401, 'not authenticated');
      }
      if (msg.type === 'start') await rooms.start(token);
      else await rooms.act(token, { name: msg.name, payload: msg.payload });
    }

    ws.on('message', (data: RawData, isBinary: boolean) => {
      if (ws.readyState !== ws.OPEN) return; // closing: ignore frames received after we decided to close
      const t = Date.now();
      tokens = Math.min(LIMITS.wsBurst, tokens + ((t - last) / 1000) * LIMITS.wsRatePerSec);
      last = t;
      if (tokens < 1) return closeWith(4429, 'rate limit');
      tokens -= 1;
      if (isBinary) return fail('BAD_MESSAGE', 'Message invalide.');
      handle(data.toString('utf8')).catch(failure);
    });
  }

  const ping = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) {
        ws.terminate();
        continue;
      }
      alive.delete(ws);
      try {
        ws.ping();
      } catch {
        ws.terminate();
      }
    }
  }, deps.pingIntervalMs ?? 30_000);

  return {
    close() {
      clearInterval(ping);
      server.off('upgrade', onUpgrade);
      for (const ws of wss.clients) ws.terminate();
      return new Promise((resolve) => wss.close(() => resolve()));
    },
  };
}
