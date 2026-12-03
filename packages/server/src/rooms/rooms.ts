import type { ActionErrorCode, ActionIntent, MatchState, PlayerId, PlayerView } from '@webgames/engine';
import type { PluginRegistry } from '../plugins/registry.js';
import type { RulesSandbox } from '../sandbox/sandbox.js';
import type { RoomRecord, RoomStatus, RoomStore } from '../store/types.js';
import { hashToken, newRoomCode, newToken } from './codes.js';

export type RoomErrorCode =
  | 'NO_SUCH_PLUGIN' | 'NO_SUCH_ROOM' | 'ROOM_FULL' | 'ALREADY_STARTED' | 'NOT_HOST'
  | 'NOT_ENOUGH_PLAYERS' | 'BAD_TOKEN' | 'NOT_STARTED' | 'ACTION_REJECTED' | 'RULES_UNAVAILABLE' | 'INVALID_NAME';

export class RoomError extends Error {
  constructor(
    readonly code: RoomErrorCode,
    message: string = code,
    readonly detail?: { code: ActionErrorCode; message: string },
  ) {
    super(message);
    this.name = 'RoomError';
  }
}

export interface LobbyInfo {
  code: string;
  plugin: { id: string; version: string; name: string };
  status: RoomStatus;
  players: { seat: PlayerId; name: string; isHost: boolean }[];
  min: number;
  max: number;
}
export type RoomEvent =
  | { type: 'lobby'; lobby: LobbyInfo }
  | { type: 'views'; views: Record<PlayerId, PlayerView<unknown>> }; // one view per seat; transports send each client only its own

export interface RoomService {
  create(pluginId: string, hostName: string): Promise<{ code: string; token: string; seat: PlayerId }>;
  join(code: string, name: string): Promise<{ token: string; seat: PlayerId }>;
  authenticate(token: string): { code: string; seat: PlayerId };
  lobby(code: string): LobbyInfo;
  start(token: string): Promise<void>;
  act(token: string, intent: ActionIntent): Promise<void>;
  viewFor(token: string): Promise<PlayerView<unknown> | null>;
  subscribe(code: string, listener: (e: RoomEvent) => void): () => void;
}

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

function cleanName(raw: unknown): string {
  const n = typeof raw === 'string' ? raw.trim() : '';
  if (n.length < 1 || n.length > 24 || CONTROL.test(n)) throw new RoomError('INVALID_NAME', 'pseudo invalide (1 à 24 caractères)');
  return n;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
/** Light boundary check: sandbox output is untrusted JSON. Never merged into anything. */
function checkMatch(m: unknown): MatchState<unknown> {
  if (!isObj(m) || !Number.isInteger(m.seq) || !isStrArr(m.players) || !isStrArr(m.active)) throw new Error('malformed match');
  return m as unknown as MatchState<unknown>;
}
function checkViews(v: unknown, seats: PlayerId[]): Record<PlayerId, PlayerView<unknown>> {
  if (!isObj(v)) throw new Error('malformed views');
  for (const s of seats) if (!Object.hasOwn(v, s) || !isObj(v[s])) throw new Error('malformed views');
  return v as Record<PlayerId, PlayerView<unknown>>;
}

export function createRoomService(opts: {
  store: RoomStore;
  registry: PluginRegistry;
  now?: () => number;
  log?: (msg: string, data?: unknown) => void;
}): RoomService {
  const { store, registry } = opts;
  const now = opts.now ?? Date.now;
  const log = opts.log ?? (() => {});
  // underlying sandbox/plugin error is logged server-side only; clients get a fixed message
  const unavailable = (e: unknown) => {
    log('rules unavailable', e instanceof Error ? e : new Error(String(e)));
    return new RoomError('RULES_UNAVAILABLE', 'rules unavailable');
  };
  const listeners = new Map<string, Set<(e: RoomEvent) => void>>();
  const queues = new Map<string, Promise<void>>();

  /** Serialises mutating ops per room; a rejected op does not poison the chain. */
  function enqueue<T>(code: string, fn: () => Promise<T>): Promise<T> {
    const run = (queues.get(code) ?? Promise.resolve()).then(fn);
    const tail: Promise<void> = run.then(
      () => undefined,
      () => undefined,
    );
    queues.set(code, tail);
    void tail.then(() => {
      if (queues.get(code) === tail) queues.delete(code);
    });
    return run;
  }

  function emit(code: string, e: RoomEvent): void {
    for (const l of [...(listeners.get(code) ?? [])]) {
      try {
        l(e);
      } catch (err) {
        log('listener threw', err);
      }
    }
  }

  const getRoom = (code: string): RoomRecord => {
    const room = store.getRoom(code);
    if (!room) throw new RoomError('NO_SUCH_ROOM', 'salon introuvable');
    return room;
  };
  const sandboxOf = (room: RoomRecord): RulesSandbox => {
    try {
      return registry.sandbox(room.pluginId, room.pluginVersion);
    } catch (e) {
      throw unavailable(e);
    }
  };

  function lobby(code: string): LobbyInfo {
    const room = getRoom(code);
    const manifest = registry.get(room.pluginId, room.pluginVersion)?.manifest;
    if (!manifest) throw unavailable(new Error('plugin missing'));
    return {
      code,
      plugin: { id: room.pluginId, version: room.pluginVersion, name: manifest.name },
      status: room.status,
      players: store.getPlayers(code).map((p) => ({ seat: p.seat, name: p.name, isHost: p.isHost })),
      min: manifest.players.min,
      max: manifest.players.max,
    };
  }

  function authenticate(token: string): { code: string; seat: PlayerId } {
    const found = typeof token === 'string' ? store.findByTokenHash(hashToken(token)) : undefined;
    if (!found) throw new RoomError('BAD_TOKEN', 'jeton invalide');
    return { code: found.room.code, seat: found.player.seat };
  }

  async function viewsOf(room: RoomRecord, match: MatchState<unknown>, seats: PlayerId[]) {
    try {
      return checkViews(await sandboxOf(room).viewsFor(match, seats), seats);
    } catch (e) {
      throw e instanceof RoomError ? e : unavailable(e);
    }
  }

  return {
    async create(pluginId, hostName) {
      const name = cleanName(hostName);
      const plugin = registry.latest(pluginId);
      if (!plugin) throw new RoomError('NO_SUCH_PLUGIN', 'jeu inconnu');
      let code = newRoomCode();
      while (store.getRoom(code)) code = newRoomCode();
      const token = newToken();
      const t = now();
      // seed fixed at creation (RoomRecord.seed is not patchable); only ever handed to the sandbox
      store.createRoom({ code, pluginId, pluginVersion: plugin.version, status: 'lobby', seed: newToken(), match: null, result: null, source: 'human', createdAt: t, updatedAt: t });
      store.addPlayer({ roomCode: code, seat: '0', name, tokenHash: hashToken(token), isHost: true });
      return { code, token, seat: '0' };
    },

    async join(code, rawName) {
      const name = cleanName(rawName);
      return enqueue(code, async () => {
        const info = lobby(code);
        if (info.status !== 'lobby') throw new RoomError('ALREADY_STARTED', 'la partie a déjà commencé');
        if (info.players.length >= info.max) throw new RoomError('ROOM_FULL', 'salon plein');
        const token = newToken();
        const seat = String(info.players.length);
        store.addPlayer({ roomCode: code, seat, name, tokenHash: hashToken(token), isHost: false });
        emit(code, { type: 'lobby', lobby: lobby(code) });
        return { token, seat };
      });
    },

    authenticate,
    lobby,

    async start(token) {
      const { code, seat } = authenticate(token);
      await enqueue(code, async () => {
        const room = getRoom(code);
        const info = lobby(code);
        if (!info.players.find((p) => p.seat === seat)?.isHost) throw new RoomError('NOT_HOST', "seul l'hôte peut démarrer");
        if (room.status !== 'lobby') throw new RoomError('ALREADY_STARTED', 'la partie a déjà commencé');
        if (info.players.length < info.min) throw new RoomError('NOT_ENOUGH_PLAYERS', 'pas assez de joueurs');
        let match: MatchState<unknown>;
        try {
          match = checkMatch(await sandboxOf(room).createMatch(info.players.length, room.seed));
        } catch (e) {
          throw e instanceof RoomError ? e : unavailable(e);
        }
        const views = await viewsOf(room, match, match.players);
        store.updateRoom(code, { status: 'playing', match, updatedAt: now() });
        emit(code, { type: 'lobby', lobby: lobby(code) });
        emit(code, { type: 'views', views });
      });
    },

    async act(token, intent) {
      const { code, seat } = authenticate(token);
      await enqueue(code, async () => {
        const room = getRoom(code);
        if (room.status === 'lobby' || !room.match) throw new RoomError('NOT_STARTED', "la partie n'a pas commencé");
        let next: MatchState<unknown>;
        try {
          const r = await sandboxOf(room).applyAction(room.match, seat, intent);
          if (!r.ok) throw new RoomError('ACTION_REJECTED', r.error.message, { code: r.error.code, message: r.error.message });
          next = checkMatch(r.match);
        } catch (e) {
          throw e instanceof RoomError ? e : unavailable(e);
        }
        const result = next.result ?? null;
        const status: RoomStatus = result ? 'finished' : 'playing';
        store.commitAction(code, { player: seat, name: intent.name, payload: intent.payload }, next, status, result, now());
        // the move is persisted: a failure from here on must not fail the act
        try {
          emit(code, { type: 'views', views: await viewsOf(room, next, next.players) });
        } catch (e) {
          log('viewsFor failed after commit', e);
        }
        if (status === 'finished') emit(code, { type: 'lobby', lobby: lobby(code) });
      });
    },

    async viewFor(token) {
      const { code, seat } = authenticate(token);
      const room = getRoom(code);
      if (room.status === 'lobby' || !room.match) return null;
      const v = await viewsOf(room, room.match, [seat]);
      return v[seat] as PlayerView<unknown>;
    },

    subscribe(code, listener) {
      let set = listeners.get(code);
      if (!set) listeners.set(code, (set = new Set()));
      const mine = set;
      mine.add(listener);
      return () => {
        mine.delete(listener);
        if (mine.size === 0 && listeners.get(code) === mine) listeners.delete(code);
      };
    },
  };
}
