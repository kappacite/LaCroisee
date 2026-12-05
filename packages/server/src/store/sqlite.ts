import { DatabaseSync } from 'node:sqlite';
import type { GameResult, LoggedAction, MatchState } from '@webgames/engine';
import type { PlayerRecord, PluginRecord, RoomRecord, RoomStatus, RoomStore } from './types.js';

const SCHEMA_VERSION = 1;
const SCHEMA = `
CREATE TABLE plugins (
  id TEXT NOT NULL, version TEXT NOT NULL, manifest TEXT NOT NULL, sha256 TEXT NOT NULL,
  status TEXT NOT NULL, installed_at INTEGER NOT NULL, PRIMARY KEY (id, version));
CREATE TABLE rooms (
  code TEXT PRIMARY KEY, plugin_id TEXT NOT NULL, plugin_version TEXT NOT NULL, status TEXT NOT NULL,
  seed TEXT NOT NULL, match TEXT, result TEXT, source TEXT NOT NULL,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE players (
  room_code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE, seat TEXT NOT NULL, name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE, is_host INTEGER NOT NULL, PRIMARY KEY (room_code, seat));
CREATE TABLE actions (
  room_code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE, seq INTEGER NOT NULL, player TEXT NOT NULL,
  name TEXT NOT NULL, payload TEXT, PRIMARY KEY (room_code, seq));
CREATE INDEX rooms_status_updated ON rooms(status, updated_at);
`;

type Row = Record<string, unknown>;
const json = (v: unknown): string | null => (v === null || v === undefined ? null : JSON.stringify(v));
const parse = <T>(s: unknown): T | null => (typeof s === 'string' ? (JSON.parse(s) as T) : null);

const toRoom = (r: Row): RoomRecord => ({
  code: r['code'] as string,
  pluginId: r['plugin_id'] as string,
  pluginVersion: r['plugin_version'] as string,
  status: r['status'] as RoomStatus,
  seed: r['seed'] as string,
  match: parse<MatchState<unknown>>(r['match']),
  result: parse<GameResult>(r['result']),
  source: r['source'] as RoomRecord['source'],
  createdAt: r['created_at'] as number,
  updatedAt: r['updated_at'] as number,
});
const toPlayer = (r: Row): PlayerRecord => ({
  roomCode: r['room_code'] as string,
  seat: r['seat'] as string,
  name: r['name'] as string,
  tokenHash: r['token_hash'] as string,
  isHost: r['is_host'] === 1,
});
const toPlugin = (r: Row): PluginRecord => ({
  id: r['id'] as string,
  version: r['version'] as string,
  manifest: JSON.parse(r['manifest'] as string) as PluginRecord['manifest'],
  sha256: r['sha256'] as string,
  status: r['status'] as PluginRecord['status'],
  installedAt: r['installed_at'] as number,
});

export function createSqliteStore(file: string): RoomStore {
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    const v = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
    if (v > SCHEMA_VERSION) throw new Error(`database schema v${v} is newer than supported v${SCHEMA_VERSION}`);
    if (v === 0) {
      db.exec('BEGIN');
      try {
        db.exec(SCHEMA);
        db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    }
  } catch (e) {
    db.close();
    throw e;
  }

  const tx = <T>(fn: () => T): T => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      db.exec('COMMIT');
      return r;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };

  const insRoom = db.prepare(
    'INSERT INTO rooms (code, plugin_id, plugin_version, status, seed, match, result, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  );
  const selRoom = db.prepare('SELECT * FROM rooms WHERE code = ?');
  const updRoom = db.prepare('UPDATE rooms SET status = ?, match = ?, result = ?, updated_at = ? WHERE code = ?');
  const insPlayer = db.prepare('INSERT INTO players (room_code, seat, name, token_hash, is_host) VALUES (?, ?, ?, ?, ?)');
  const selPlayers = db.prepare('SELECT * FROM players WHERE room_code = ? ORDER BY CAST(seat AS INTEGER)');
  const selByToken = db.prepare('SELECT * FROM players WHERE token_hash = ?');
  const insAction = db.prepare('INSERT INTO actions (room_code, seq, player, name, payload) VALUES (?, ?, ?, ?, ?)');
  const selActions = db.prepare('SELECT player, name, payload FROM actions WHERE room_code = ? ORDER BY seq');
  const selFinished = db.prepare("SELECT * FROM rooms WHERE status = 'finished' ORDER BY updated_at");
  const selFinishedBy = db.prepare("SELECT * FROM rooms WHERE status = 'finished' AND plugin_id = ? ORDER BY updated_at");
  const delStale = db.prepare("DELETE FROM rooms WHERE status <> 'finished' AND updated_at < ?");
  const delUnfinished = db.prepare("DELETE FROM rooms WHERE status <> 'finished' AND plugin_id = ? AND plugin_version = ?");
  const insPlugin = db.prepare('INSERT INTO plugins (id, version, manifest, sha256, status, installed_at) VALUES (?, ?, ?, ?, ?, ?)');
  const selPlugin = db.prepare('SELECT * FROM plugins WHERE id = ? AND version = ?');
  const selPlugins = db.prepare('SELECT * FROM plugins ORDER BY installed_at, id, version');
  const updPlugin = db.prepare('UPDATE plugins SET status = ? WHERE id = ? AND version = ?');

  const need = (code: string): RoomRecord => {
    const r = selRoom.get(code) as Row | undefined;
    if (!r) throw new Error(`unknown room ${code}`);
    return toRoom(r);
  };

  return {
    createRoom: (r) => {
      insRoom.run(r.code, r.pluginId, r.pluginVersion, r.status, r.seed, json(r.match), json(r.result), r.source, r.createdAt, r.updatedAt);
    },
    getRoom: (code) => {
      const r = selRoom.get(code) as Row | undefined;
      return r && toRoom(r);
    },
    updateRoom: (code, patch) => {
      const cur = need(code);
      const status = patch.status ?? cur.status;
      const match = patch.match !== undefined ? patch.match : cur.match;
      const result = patch.result !== undefined ? patch.result : cur.result;
      updRoom.run(status, json(match), json(result), patch.updatedAt ?? cur.updatedAt, code);
    },
    addPlayer: (p) => {
      insPlayer.run(p.roomCode, p.seat, p.name, p.tokenHash, p.isHost ? 1 : 0);
    },
    getPlayers: (code) => (selPlayers.all(code) as Row[]).map(toPlayer),
    findByTokenHash: (h) => {
      const p = selByToken.get(h) as Row | undefined;
      if (!p) return undefined;
      const player = toPlayer(p);
      return { room: need(player.roomCode), player };
    },
    commitAction: (code, action, match, status, result, now) => {
      tx(() => {
        need(code);
        insAction.run(code, match.seq, action.player, action.name, action.payload === undefined ? null : JSON.stringify(action.payload));
        updRoom.run(status, json(match), json(result), now, code);
      });
    },
    getActions: (code) =>
      (selActions.all(code) as Row[]).map(
        (r): LoggedAction => ({ player: r['player'] as string, name: r['name'] as string, payload: typeof r['payload'] === 'string' ? (JSON.parse(r['payload']) as unknown) : undefined }),
      ),
    listFinished: (pluginId) =>
      ((pluginId === undefined ? selFinished.all() : selFinishedBy.all(pluginId)) as Row[]).map(toRoom),
    purgeAbandoned: (olderThan) => Number(delStale.run(olderThan).changes),
    deleteUnfinished: (pluginId, version) => Number(delUnfinished.run(pluginId, version).changes),
    addPlugin: (p) => {
      insPlugin.run(p.id, p.version, JSON.stringify(p.manifest), p.sha256, p.status, p.installedAt);
    },
    getPlugin: (id, version) => {
      const r = selPlugin.get(id, version) as Row | undefined;
      return r && toPlugin(r);
    },
    listPlugins: () => (selPlugins.all() as Row[]).map(toPlugin),
    setPluginStatus: (id, version, status) => {
      if (Number(updPlugin.run(status, id, version).changes) === 0) throw new Error('unknown plugin');
    },
    close: () => db.close(),
  };
}
