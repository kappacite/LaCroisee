import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { MatchState } from '@webgames/engine';
import {
  createMemoryStore,
  createSqliteStore,
  type PluginRecord,
  type RoomRecord,
  type RoomStore,
} from '../src/index.js';

const match = (seq: number, extra: unknown = {}): MatchState<unknown> => ({
  game: { n: seq, extra },
  players: ['0', '1'],
  active: ['0'],
  seq,
  rng: [1, 2, 3, 4] as never,
});
const room = (code: string, over: Partial<RoomRecord> = {}): RoomRecord => ({
  code, pluginId: 'p', pluginVersion: '1.0.0', status: 'playing', seed: 's',
  match: match(0), result: null, source: 'human', createdAt: 1, updatedAt: 1, ...over,
});
const plugin = (over: Partial<PluginRecord> = {}): PluginRecord => ({
  id: 'p', version: '1.0.0', manifest: { id: 'p' } as never, sha256: 'abc', status: 'active', installedAt: 5, ...over,
});
const player = (code: string, seat: string, over = {}) => ({
  roomCode: code, seat, name: `n${seat}`, tokenHash: `h-${code}-${seat}`, isHost: seat === '0', ...over,
});
const act = (name: string) => ({ player: '0', name, payload: { v: 1 } });

function runStoreContract(name: string, factory: () => RoomStore): void {
  describe(`RoomStore contract: ${name}`, () => {
    let s: RoomStore;
    const open = (): RoomStore => (s = factory());
    afterEach(() => s?.close());

    it('round-trips room, players, plugin and finds by token hash', () => {
      open();
      s.createRoom(room('A'));
      s.addPlayer(player('A', '1'));
      s.addPlayer(player('A', '0'));
      s.addPlayer(player('A', '10'));
      expect(s.getRoom('A')).toEqual(room('A'));
      expect(s.getRoom('Z')).toBeUndefined();
      expect(s.getPlayers('A').map((p) => p.seat)).toEqual(['0', '1', '10']);
      expect(s.getPlayers('A')[0]?.isHost).toBe(true);
      const f = s.findByTokenHash('h-A-1');
      expect(f?.player.seat).toBe('1');
      expect(f?.room.code).toBe('A');
      expect(s.findByTokenHash('nope')).toBeUndefined();
      s.addPlugin(plugin());
      expect(s.getPlugin('p', '1.0.0')).toEqual(plugin());
      expect(s.listPlugins()).toHaveLength(1);
      s.setPluginStatus('p', '1.0.0', 'disabled');
      expect(s.getPlugin('p', '1.0.0')?.status).toBe('disabled');
    });

    it('rejects duplicate plugin, unknown rooms', () => {
      open();
      s.addPlugin(plugin());
      expect(() => s.addPlugin(plugin())).toThrow();
      s.addPlugin(plugin({ version: '2.0.0' }));
      expect(() => s.addPlayer(player('X', '0'))).toThrow();
      expect(() => s.updateRoom('X', { status: 'finished' })).toThrow();
      expect(() => s.commitAction('X', act('a'), match(1), 'playing', null, 2)).toThrow();
    });

    it('updateRoom patches fields', () => {
      open();
      s.createRoom(room('A'));
      s.updateRoom('A', { status: 'finished', result: { winners: ['0'] }, updatedAt: 9 });
      expect(s.getRoom('A')).toMatchObject({ status: 'finished', result: { winners: ['0'] }, updatedAt: 9 });
    });

    it('payload round-trips: null stays null, undefined stays undefined', () => {
      open();
      s.createRoom(room('P'));
      s.commitAction('P', { player: '0', name: 'n', payload: null }, match(1), 'playing', null, 2);
      s.commitAction('P', { player: '0', name: 'u', payload: undefined }, match(2), 'playing', null, 3);
      const [n, u] = s.getActions('P');
      expect(n?.payload).toBeNull();
      expect(u?.payload).toBeUndefined();
    });

    it('commitAction logs in order and is atomic on duplicate seq', () => {
      open();
      s.createRoom(room('A'));
      s.commitAction('A', act('b'), match(2), 'playing', null, 3);
      s.commitAction('A', act('a'), match(1), 'playing', null, 2);
      expect(s.getActions('A').map((a) => a.name)).toEqual(['a', 'b']);
      expect(s.getRoom('A')?.match?.seq).toBe(1);
      expect(() => s.commitAction('A', act('dup'), match(2), 'finished', { winners: [] }, 99)).toThrow();
      expect(s.getRoom('A')).toMatchObject({ status: 'playing', result: null, updatedAt: 2 });
      expect(s.getRoom('A')?.match?.seq).toBe(1);
      expect(s.getActions('A')).toHaveLength(2);
    });

    it('does not share references with callers', () => {
      open();
      const r = room('A');
      s.createRoom(r);
      (r.match as { game: { n: number } }).game.n = 42;
      const got = s.getRoom('A');
      (got!.match as { game: { n: number } }).game.n = 43;
      expect((s.getRoom('A')!.match as { game: { n: number } }).game.n).toBe(0);
    });

    it('keeps own __proto__ keys as data', () => {
      open();
      const evil = JSON.parse('{"__proto__":{"x":1}}') as unknown;
      s.createRoom(room('A', { match: match(0, evil) }));
      const got = s.getRoom('A')!.match!.game as { extra: object };
      expect(Object.keys(got.extra)).toEqual(['__proto__']);
      expect(({} as { x?: number }).x).toBeUndefined();
    });

    it('purges only idle non-finished rooms, cascading', () => {
      open();
      s.createRoom(room('OLD', { updatedAt: 10 }));
      s.createRoom(room('FIN', { updatedAt: 10, status: 'finished' }));
      s.createRoom(room('NEW', { updatedAt: 100 }));
      s.addPlayer(player('OLD', '0'));
      s.commitAction('OLD', act('a'), match(1), 'playing', null, 10);
      expect(s.purgeAbandoned(50)).toBe(1);
      expect(s.getRoom('OLD')).toBeUndefined();
      expect(s.getPlayers('OLD')).toEqual([]);
      expect(s.getActions('OLD')).toEqual([]);
      expect(s.findByTokenHash('h-OLD-0')).toBeUndefined();
      expect(s.getRoom('FIN')).toBeDefined();
      expect(s.getRoom('NEW')).toBeDefined();
    });

    it('deleteUnfinished closes only the unfinished rooms of one plugin version, cascading', () => {
      open();
      s.createRoom(room('A'));
      s.createRoom(room('B', { status: 'playing' }));
      s.createRoom(room('F', { status: 'finished' }));
      s.createRoom(room('V', { pluginVersion: '9.9.9' }));
      s.createRoom(room('Q', { pluginId: 'q' }));
      s.addPlayer(player('A', '0'));
      expect(s.deleteUnfinished('p', '1.0.0')).toBe(2);
      expect(['A', 'B', 'F', 'V', 'Q'].map((c) => s.getRoom(c) !== undefined)).toEqual([false, false, true, true, true]);
      expect(s.getPlayers('A')).toEqual([]);
    });

    it('listFinished filters by plugin, ordered by updatedAt', () => {
      open();
      s.createRoom(room('B', { status: 'finished', updatedAt: 5 }));
      s.createRoom(room('A', { status: 'finished', updatedAt: 3 }));
      s.createRoom(room('C', { status: 'finished', pluginId: 'q', updatedAt: 4 }));
      s.createRoom(room('D'));
      expect(s.listFinished().map((r) => r.code)).toEqual(['A', 'C', 'B']);
      expect(s.listFinished('p').map((r) => r.code)).toEqual(['A', 'B']);
    });
  });
}

const dirs: string[] = [];
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'wg-store-'));
  dirs.push(d);
  return join(d, 't.db');
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

runStoreContract('memory', () => createMemoryStore());
runStoreContract('sqlite', () => createSqliteStore(tmp()));

describe('sqlite specifics', () => {
  it('persists across reopen', () => {
    const f = tmp();
    const a = createSqliteStore(f);
    a.createRoom(room('A'));
    a.addPlayer(player('A', '0'));
    a.addPlugin(plugin());
    a.close();
    const b = createSqliteStore(f);
    try {
      expect(b.getRoom('A')).toEqual(room('A'));
      expect(b.getPlayers('A')).toHaveLength(1);
      expect(b.getPlugin('p', '1.0.0')).toBeDefined();
    } finally {
      b.close();
    }
  });

  it('stores injection strings as data', () => {
    const s = createSqliteStore(tmp());
    try {
      const name = "'); DROP TABLE rooms;--";
      s.createRoom(room('A'));
      s.addPlayer(player('A', '0', { name }));
      expect(s.getPlayers('A')[0]?.name).toBe(name);
      expect(s.getRoom('A')).toBeDefined();
    } finally {
      s.close();
    }
  });

  it('refuses a database newer than the code', async () => {
    const f = tmp();
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(f);
    db.exec('PRAGMA user_version = 2');
    db.close();
    expect(() => createSqliteStore(f)).toThrow();
  });
});
