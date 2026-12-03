import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yazl from 'yazl';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import { pack } from '@webgames/sdk/cli';
import { readPluginZip } from '@webgames/sdk/plugin-zip';
import { createRegistry, type PluginRegistry } from '../src/plugins/registry.js';
import { hashToken, newRoomCode, newToken } from '../src/rooms/codes.js';
import { createRoomService, RoomError, type RoomEvent, type RoomService } from '../src/rooms/rooms.js';
import { createMemoryStore } from '../src/store/memory.js';
import type { RoomStore } from '../src/store/types.js';

const runnerPath = inject('runnerPath');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wg-rooms-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

let tttZip: Buffer;
let secretZip: Buffer;
let trapZip: Buffer;
const packFixture = async (rel: string) => {
  const { zipPath } = await pack(fileURLToPath(new URL(rel, import.meta.url)), { outDir: root, skipChecks: true });
  return fs.readFileSync(zipPath);
};
beforeAll(async () => {
  tttZip = await packFixture('../../sdk/test/fixtures/tictactoe');
  secretZip = await packFixture('./fixtures/secret');
  // tictactoe whose `place` throws: the sandbox reports a game error
  const z = await readPluginZip(tttZip);
  const rules =
    'const s = { "~standard": { version: 1, vendor: "t", validate: (v) => ({ value: v }) } };' +
    'export default { setup: () => ({}), actions: { place: { schema: s, apply() { throw new Error("boom"); } } }, playerView: (g) => g };';
  trapZip = await new Promise<Buffer>((resolve, reject) => {
    const zf = new yazl.ZipFile();
    for (const [n, c] of z.files) {
      const body = n === 'manifest.json' ? JSON.stringify({ ...z.manifest, id: 'trap' }) : n === 'server/rules.js' ? rules : c;
      zf.addBuffer(Buffer.from(body), n, { forceZip64Format: false });
    }
    const chunks: Buffer[] = [];
    zf.outputStream.on('data', (c: Buffer) => chunks.push(c)).on('end', () => resolve(Buffer.concat(chunks))).on('error', reject);
    zf.end();
  });
});

let reg: PluginRegistry;
let store: RoomStore;
let svc: RoomService;
afterEach(async () => {
  await reg?.dispose();
});
async function setup(log?: (m: string, d?: unknown) => void) {
  store = createMemoryStore();
  reg = createRegistry({ dataDir: fs.mkdtempSync(path.join(root, 'd-')), store, runnerPath });
  for (const z of [tttZip, secretZip, trapZip]) await reg.install(z);
  svc = createRoomService({ store, registry: reg, log });
}
const err = (p: Promise<unknown>) => p.then(() => undefined, (e: unknown) => e as RoomError);
async function twoPlayers(game = 'tictactoe') {
  const a = await svc.create(game, 'Alice');
  const b = await svc.join(a.code, 'Bob');
  return { code: a.code, t0: a.token, t1: b.token };
}
const place = (cell: number) => ({ name: 'place', payload: { cell } });

describe('codes', () => {
  it('generates 8-char codes from the alphabet and 43-char base64url tokens', () => {
    for (let i = 0; i < 50; i++) expect(newRoomCode()).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    expect(newToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hashToken('x')).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('room service', () => {
  it('create: code in alphabet, only the token hash is stored', async () => {
    await setup();
    const { code, token, seat } = await svc.create('tictactoe', '  Alice ');
    expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    expect(token).not.toBe(code);
    expect(seat).toBe('0');
    const players = store.getPlayers(code);
    expect(players[0]).toMatchObject({ name: 'Alice', isHost: true, tokenHash: hashToken(token) });
    expect(JSON.stringify([store.getRoom(code), players])).not.toContain(token);
    expect(svc.authenticate(token)).toEqual({ code, seat: '0' });
    expect(store.getRoom(code)?.pluginVersion).toBe('1.0.0');
    expect((await err(svc.create('nope', 'A')))?.code).toBe('NO_SUCH_PLUGIN');
  });

  it('join / full / after start / bad token / unknown room', async () => {
    await setup();
    const { code, t0 } = await twoPlayers();
    expect(svc.lobby(code).players.map((p) => p.seat)).toEqual(['0', '1']);
    expect((await err(svc.join(code, 'Carl')))?.code).toBe('ROOM_FULL');
    await svc.start(t0);
    expect((await err(svc.join(code, 'Carl')))?.code).toBe('ALREADY_STARTED');
    expect((await err(svc.join('ZZZZZZZZ', 'Carl')))?.code).toBe('NO_SUCH_ROOM');
    expect(() => svc.authenticate('bogus')).toThrow(RoomError);
  });

  it('start: host only, enough players, once', async () => {
    await setup();
    const a = await svc.create('tictactoe', 'Alice');
    expect((await err(svc.start(a.token)))?.code).toBe('NOT_ENOUGH_PLAYERS');
    const b = await svc.join(a.code, 'Bob');
    expect((await err(svc.start(b.token)))?.code).toBe('NOT_HOST');
    expect((await err(svc.act(a.token, place(0))))?.code).toBe('NOT_STARTED');
    expect(await svc.viewFor(a.token)).toBeNull();
    await svc.start(a.token);
    expect((await err(svc.start(a.token)))?.code).toBe('ALREADY_STARTED');
    expect(store.getRoom(a.code)?.status).toBe('playing');
  });

  it('serialises concurrent join/start', async () => {
    await setup();
    const a = await svc.create('tictactoe', 'Alice');
    const r = await Promise.allSettled([svc.join(a.code, 'B'), svc.join(a.code, 'C'), svc.join(a.code, 'D')]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(store.getPlayers(a.code)).toHaveLength(2);
  });

  it.each(['', '   ', 'x'.repeat(25), 'a\u0000b'])('rejects name %j', async (name) => {
    await setup();
    expect((await err(svc.create('tictactoe', name)))?.code).toBe('INVALID_NAME');
    const a = await svc.create('tictactoe', 'Alice');
    expect((await err(svc.join(a.code, name)))?.code).toBe('INVALID_NAME');
  });

  it('plays a full tictactoe game', async () => {
    await setup();
    const { code, t0, t1 } = await twoPlayers();
    const events: RoomEvent[] = [];
    svc.subscribe(code, (e) => events.push(e));
    await svc.start(t0);
    for (const [t, c] of [[t0, 0], [t1, 3], [t0, 1], [t1, 4], [t0, 2]] as const) await svc.act(t, place(c));
    const room = store.getRoom(code);
    expect(room?.status).toBe('finished');
    expect(room?.result).toEqual({ winners: ['0'] });
    expect(store.getActions(code).map((a) => [a.player, a.name, a.payload])).toEqual(
      [['0', 'place', { cell: 0 }], ['1', 'place', { cell: 3 }], ['0', 'place', { cell: 1 }], ['1', 'place', { cell: 4 }], ['0', 'place', { cell: 2 }]],
    );
    expect(events.filter((e) => e.type === 'views')).toHaveLength(6);
    expect(events.at(-1)).toMatchObject({ type: 'lobby', lobby: { status: 'finished' } });
    expect((await err(svc.act(t1, place(8))))?.detail?.code).toBe('GAME_OVER');
    expect((await svc.viewFor(t1))?.result).toEqual({ winners: ['0'] });
  });

  it('illegal move: ACTION_REJECTED, seq unchanged', async () => {
    await setup();
    const { code, t0, t1 } = await twoPlayers();
    await svc.start(t0);
    await svc.act(t0, place(0));
    const e = await err(svc.act(t1, place(0)));
    expect(e?.code).toBe('ACTION_REJECTED');
    expect(e?.detail?.code).toBe('INVALID_MOVE');
    expect(store.getRoom(code)?.match?.seq).toBe(1);
    expect((await err(svc.act(t0, place(5))))?.detail?.code).toBe('NOT_ACTIVE');
  });

  it('concurrent acts are serialised, none lost', async () => {
    await setup();
    const { code, t0, t1 } = await twoPlayers();
    await svc.start(t0);
    const seqs: number[] = [];
    svc.subscribe(code, (e) => e.type === 'views' && seqs.push(e.views['0']?.seq ?? -1));
    await Promise.all([svc.act(t0, place(0)), svc.act(t1, place(4))]);
    expect(seqs).toEqual([1, 2]);
    expect(store.getActions(code).map((a) => a.player)).toEqual(['0', '1']);
  });

  it('a rejected op does not break the queue; a throwing listener does not break others', async () => {
    await setup();
    const { code, t0, t1 } = await twoPlayers();
    await svc.start(t0);
    const got: RoomEvent[] = [];
    svc.subscribe(code, () => {
      throw new Error('bad listener');
    });
    const off = svc.subscribe(code, (e) => got.push(e));
    const [r1, r2] = await Promise.allSettled([svc.act(t1, place(0)), svc.act(t0, place(0))]);
    expect(r1.status).toBe('rejected');
    expect(r2.status).toBe('fulfilled');
    expect(got).toHaveLength(1);
    off();
    await svc.act(t1, place(1));
    expect(got).toHaveLength(1);
  });

  it('hidden information: a seat only gets its own secret', async () => {
    await setup();
    const { code, t0, t1 } = await twoPlayers('secret');
    const events: RoomEvent[] = [];
    svc.subscribe(code, (e) => events.push(e));
    await svc.start(t0);
    const secrets = (store.getRoom(code)?.match?.game as { secrets: Record<string, number> }).secrets;
    await svc.act(t0, { name: 'guess', payload: { n: 1 } });
    const views = events.filter((e) => e.type === 'views');
    expect(views).toHaveLength(2);
    for (const e of views) {
      if (e.type !== 'views') continue;
      // structural check (the two secrets may collide numerically, so grepping values would be flaky):
      // the view exposes exactly {mySecret, guesses}, no `secrets` map, and mySecret is the seat's own
      for (const seat of ['0', '1']) {
        const v = e.views[seat];
        expect(Object.keys(v?.view as object).sort()).toEqual(['guesses', 'mySecret']);
        expect((v?.view as { mySecret: number }).mySecret).toBe(secrets[seat]);
        expect(JSON.stringify(v)).not.toContain('secrets');
      }
    }
    expect(((await svc.viewFor(t1))?.view as { mySecret: number }).mySecret).toBe(secrets['1']);
    await svc.act(t1, { name: 'guess', payload: { n: secrets['0'] } });
    expect(store.getRoom(code)?.status).toBe('finished');
    expect(store.getRoom(code)?.result).toEqual({ winners: ['1'] });
  });

  it('sandbox failure: RULES_UNAVAILABLE, logged, stored match untouched', async () => {
    const logs: string[] = [];
    await setup((m) => logs.push(m));
    const { code, t0 } = await twoPlayers('trap');
    await svc.start(t0);
    const before = structuredClone(store.getRoom(code));
    expect((await err(svc.act(t0, place(0))))?.code).toBe('RULES_UNAVAILABLE');
    expect(logs).toContain('rules unavailable');
    expect(store.getRoom(code)).toEqual(before);
    expect(store.getActions(code)).toEqual([]);
  });

  it('views failing after commit: move stands, nothing emitted, logged', async () => {
    const logs: string[] = [];
    await setup((m) => logs.push(m));
    const { code, t0 } = await twoPlayers();
    await svc.start(t0);
    const events: RoomEvent[] = [];
    svc.subscribe(code, (e) => events.push(e));
    const sb = reg.sandbox('tictactoe', '1.0.0');
    const orig = sb.viewsFor;
    sb.viewsFor = () => Promise.reject(new Error('down'));
    await svc.act(t0, place(0));
    sb.viewsFor = orig;
    expect(store.getRoom(code)?.match?.seq).toBe(1);
    expect(events).toEqual([]);
    expect(logs).toContain('viewsFor failed after commit');
  });

  it('malformed sandbox output is RULES_UNAVAILABLE', async () => {
    await setup();
    const { code, t0 } = await twoPlayers();
    const sb = reg.sandbox('tictactoe', '1.0.0');
    sb.createMatch = () => Promise.resolve({ seq: 'x' } as never);
    expect((await err(svc.start(t0)))?.code).toBe('RULES_UNAVAILABLE');
    expect(store.getRoom(code)?.status).toBe('lobby');
  });
});
