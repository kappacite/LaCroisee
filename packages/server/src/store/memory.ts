import type { LoggedAction } from '@webgames/engine';
import type { PlayerRecord, PluginRecord, RoomRecord, RoomStore } from './types.js';

const copy = <T>(v: T): T => structuredClone(v);

export function createMemoryStore(): RoomStore {
  const rooms = new Map<string, RoomRecord>();
  const players = new Map<string, PlayerRecord[]>();
  const actions = new Map<string, Map<number, LoggedAction>>();
  const plugins = new Map<string, PluginRecord>();
  const pkey = (id: string, version: string): string => JSON.stringify([id, version]);
  const need = (code: string): RoomRecord => {
    const r = rooms.get(code);
    if (!r) throw new Error(`unknown room ${code}`);
    return r;
  };
  const seatNum = (p: PlayerRecord): number => Number.parseInt(p.seat, 10);

  return {
    createRoom(room) {
      if (rooms.has(room.code)) throw new Error(`room ${room.code} exists`);
      rooms.set(room.code, copy(room));
      players.set(room.code, []);
      actions.set(room.code, new Map());
    },
    getRoom: (code) => {
      const r = rooms.get(code);
      return r && copy(r);
    },
    updateRoom(code, patch) {
      const r = need(code);
      const p = copy(patch);
      if (p.status !== undefined) r.status = p.status;
      if (p.match !== undefined) r.match = p.match;
      if (p.result !== undefined) r.result = p.result;
      if (p.updatedAt !== undefined) r.updatedAt = p.updatedAt;
    },
    addPlayer(p) {
      need(p.roomCode);
      const list = players.get(p.roomCode)!;
      if (list.some((q) => q.seat === p.seat)) throw new Error('seat taken');
      for (const l of players.values()) if (l.some((q) => q.tokenHash === p.tokenHash)) throw new Error('token exists');
      list.push(copy(p));
    },
    getPlayers: (code) => copy([...(players.get(code) ?? [])].sort((a, b) => seatNum(a) - seatNum(b))),
    findByTokenHash(tokenHash) {
      for (const [code, list] of players) {
        const player = list.find((p) => p.tokenHash === tokenHash);
        if (player) return copy({ room: rooms.get(code)!, player });
      }
      return undefined;
    },
    commitAction(code, action, match, status, result, now) {
      const r = need(code);
      const log = actions.get(code)!;
      if (log.has(match.seq)) throw new Error(`duplicate seq ${match.seq}`);
      log.set(match.seq, copy(action));
      r.match = copy(match);
      r.status = status;
      r.result = copy(result);
      r.updatedAt = now;
    },
    getActions: (code) => copy([...(actions.get(code) ?? [])].sort((a, b) => a[0] - b[0]).map(([, a]) => a)),
    listFinished: (pluginId) =>
      copy(
        [...rooms.values()]
          .filter((r) => r.status === 'finished' && (pluginId === undefined || r.pluginId === pluginId))
          .sort((a, b) => a.updatedAt - b.updatedAt),
      ),
    purgeAbandoned(olderThan) {
      let n = 0;
      for (const [code, r] of rooms) {
        if (r.status !== 'finished' && r.updatedAt < olderThan) {
          rooms.delete(code);
          players.delete(code);
          actions.delete(code);
          n++;
        }
      }
      return n;
    },
    deleteUnfinished(pluginId, version) {
      let n = 0;
      for (const [code, r] of rooms) {
        if (r.status !== 'finished' && r.pluginId === pluginId && r.pluginVersion === version) {
          rooms.delete(code);
          players.delete(code);
          actions.delete(code);
          n++;
        }
      }
      return n;
    },
    addPlugin(p) {
      const k = pkey(p.id, p.version);
      if (plugins.has(k)) throw new Error(`plugin ${p.id}@${p.version} exists`);
      plugins.set(k, copy(p));
    },
    getPlugin: (id, version) => {
      const p = plugins.get(pkey(id, version));
      return p && copy(p);
    },
    listPlugins: () => copy([...plugins.values()]),
    setPluginStatus(id, version, status) {
      const p = plugins.get(pkey(id, version));
      if (!p) throw new Error('unknown plugin');
      p.status = status;
    },
    close() {},
  };
}
