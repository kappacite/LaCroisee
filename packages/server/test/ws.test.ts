import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import { pack } from '@webgames/sdk/cli';
import type { ServerConfig } from '../src/config.js';
import { createHttpServer } from '../src/http/server.js';
import { createRegistry, type PluginRegistry } from '../src/plugins/registry.js';
import { createRoomService, type RoomService } from '../src/rooms/rooms.js';
import { createMemoryStore } from '../src/store/memory.js';
import { parseClientMessage } from '../src/ws/protocol.js';
import { attachWebSocket } from '../src/ws/transport.js';

const runnerPath = inject('runnerPath');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wg-ws-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
const ORIGIN = 'http://localhost:5173';

let tttZip: Buffer;
let secretZip: Buffer;
const packFixture = async (rel: string) => {
  const { zipPath } = await pack(fileURLToPath(new URL(rel, import.meta.url)), { outDir: root, skipChecks: true });
  return fs.readFileSync(zipPath);
};
beforeAll(async () => {
  tttZip = await packFixture('../../sdk/test/fixtures/tictactoe');
  secretZip = await packFixture('./fixtures/secret');
});

type Msg = { v: number; type: string; [k: string]: unknown };
interface Client {
  ws: WebSocket;
  msgs: Msg[];
  closed: Promise<number>;
  send(m: unknown): void;
  waitFor(pred: (m: Msg) => boolean): Promise<Msg>;
}

let reg: PluginRegistry;
let srv: ReturnType<typeof createHttpServer>;
let wsh: { close(): Promise<void> };
let rooms: RoomService;
let port: number;
const clients: WebSocket[] = [];
const logs: unknown[][] = [];

async function setup(opts: { authTimeoutMs?: number } = {}) {
  const store = createMemoryStore();
  reg = createRegistry({ dataDir: fs.mkdtempSync(path.join(root, 'd-')), store, runnerPath });
  await reg.install(tttZip);
  await reg.install(secretZip);
  rooms = createRoomService({ store, registry: reg });
  const config: ServerConfig = { port: 0, host: '127.0.0.1', dataDir: root, adminToken: 'x'.repeat(32), allowedOrigins: [ORIGIN], purgeAfterDays: 7, webDir: null, trustProxy: false, bundledPluginsDir: null };
  srv = createHttpServer({ config, registry: reg, rooms });
  wsh = attachWebSocket(srv, { rooms, config, log: (...a) => logs.push(a), ...opts });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  port = (srv.address() as AddressInfo).port;
}
afterEach(async () => {
  for (const c of clients.splice(0)) c.terminate();
  await wsh?.close();
  if (srv?.listening) await new Promise((r) => srv.close(r));
  await reg?.dispose();
  logs.length = 0;
});

function connect(headers: Record<string, string> | undefined = { origin: ORIGIN }, p = '/ws'): Promise<Client> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}${p}`, { headers });
  clients.push(ws);
  const msgs: Msg[] = [];
  const waiters: { pred: (m: Msg) => boolean; res: (m: Msg) => void }[] = [];
  ws.on('message', (d) => {
    const m = JSON.parse(d.toString()) as Msg;
    msgs.push(m);
    for (const w of [...waiters]) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.res(m); }
  });
  const closed = new Promise<number>((r) => ws.on('close', (code) => r(code)));
  const c: Client = {
    ws,
    msgs,
    closed,
    send: (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)),
    waitFor: (pred) => {
      const found = msgs.find(pred);
      return found ? Promise.resolve(found) : new Promise((res) => waiters.push({ pred, res }));
    },
  };
  return new Promise((resolve, reject) => {
    ws.once('open', () => resolve(c));
    ws.once('error', reject);
  });
}
const auth = (token: string) => ({ v: 1, type: 'auth', token });
async function authed(token: string) {
  const c = await connect();
  c.send(auth(token));
  await c.waitFor((m) => m.type === 'lobby');
  return c;
}
async function twoPlayers(game: string) {
  const a = await rooms.create(game, 'Alice');
  const b = await rooms.join(a.code, 'Bob');
  return { code: a.code, t0: a.token, t1: b.token };
}
const tick = (ms = 100) => new Promise((r) => setTimeout(r, ms));

describe('parseClientMessage', () => {
  it('accepts valid messages and rejects the rest', () => {
    expect(parseClientMessage('{"v":1,"type":"start"}')).toEqual({ v: 1, type: 'start' });
    expect(parseClientMessage('{"v":1,"type":"action","name":"place","payload":{"a":1}}')).toMatchObject({ type: 'action' });
    expect(parseClientMessage('nope')).toEqual({ error: 'BAD_MESSAGE' });
    expect(parseClientMessage('{"v":1,"type":"start","x":1}')).toEqual({ error: 'BAD_MESSAGE' });
    expect(parseClientMessage('{"v":1,"type":"action","name":"","payload":1}')).toEqual({ error: 'BAD_MESSAGE' });
    expect(parseClientMessage(`{"v":1,"type":"action","name":"${'a'.repeat(65)}","payload":1}`)).toEqual({ error: 'BAD_MESSAGE' });
    expect(parseClientMessage('{"v":2,"type":"start"}')).toEqual({ error: 'PROTOCOL_VERSION' });
    expect(parseClientMessage('[1]')).toEqual({ error: 'BAD_MESSAGE' });
  });
});

describe('websocket transport', () => {
  it('auth -> welcome + lobby (+ no view before start)', async () => {
    await setup();
    const { code, t0 } = await twoPlayers('tictactoe');
    const c = await authed(t0);
    expect(c.msgs.map((m) => m.type)).toEqual(['welcome', 'lobby']);
    expect(c.msgs[0]).toMatchObject({ v: 1, code, seat: '0' });
  });

  it('rejects wrong/missing Origin and other paths', async () => {
    await setup();
    await expect(connect({ origin: 'http://evil.example' })).rejects.toThrow(/403/);
    await expect(connect({})).rejects.toThrow(/403/);
    await expect(connect({ origin: ORIGIN }, '/other')).rejects.toThrow(/404/);
    expect((await connect({ origin: ORIGIN }, '/ws?x=1')).ws.readyState).toBe(WebSocket.OPEN);
  });

  it('closes 4408 without auth in time', async () => {
    await setup({ authTimeoutMs: 50 });
    const c = await connect();
    expect(await c.closed).toBe(4408);
  });

  it('bad token -> BAD_TOKEN + 4401; message before auth -> NOT_AUTHENTICATED + 4401', async () => {
    await setup();
    const a = await connect();
    a.send(auth('nope'));
    expect((await a.waitFor((m) => m.type === 'error')).code).toBe('BAD_TOKEN');
    expect(await a.closed).toBe(4401);
    const b = await connect();
    b.send({ v: 1, type: 'start' });
    expect((await b.waitFor((m) => m.type === 'error')).code).toBe('NOT_AUTHENTICATED');
    expect(await b.closed).toBe(4401);
  });

  it('second auth -> ALREADY_AUTHENTICATED, stays open', async () => {
    await setup();
    const { t0 } = await twoPlayers('tictactoe');
    const c = await authed(t0);
    c.send(auth(t0));
    expect((await c.waitFor((m) => m.type === 'error')).code).toBe('ALREADY_AUTHENTICATED');
    expect(c.ws.readyState).toBe(WebSocket.OPEN);
  });

  it('hidden info: each seat only ever receives its own view', async () => {
    await setup();
    const { t0, t1 } = await twoPlayers('secret');
    const c0 = await authed(t0);
    const c1 = await authed(t1);
    c0.send({ v: 1, type: 'start' });
    await c0.waitFor((m) => m.type === 'view');
    await c1.waitFor((m) => m.type === 'view');
    c0.send({ v: 1, type: 'action', name: 'guess', payload: { n: 1 } });
    await c1.waitFor((m) => m.type === 'view' && (m.view as { seq: number }).seq > 0);
    await tick();
    for (const [c, seat] of [[c0, '0'], [c1, '1']] as const) {
      const views = c.msgs.filter((m) => m.type === 'view');
      expect(views.length).toBeGreaterThanOrEqual(2);
      for (const m of views) {
        const v = m.view as { me: string; view: object };
        expect(v.me).toBe(seat);
        expect(Object.keys(v.view).sort()).toEqual(['guesses', 'mySecret']);
      }
      expect(JSON.stringify(c.msgs)).not.toContain('secrets');
    }
  });

  it('invalid action -> ACTION_REJECTED with detail, connection stays open', async () => {
    await setup();
    const { t0, t1 } = await twoPlayers('tictactoe');
    const c0 = await authed(t0);
    const c1 = await authed(t1);
    c0.send({ v: 1, type: 'start' });
    await c1.waitFor((m) => m.type === 'view');
    c1.send({ v: 1, type: 'action', name: 'place', payload: { cell: 0 } }); // not seat 1's turn
    const e = await c1.waitFor((m) => m.type === 'error');
    expect(e.code).toBe('ACTION_REJECTED');
    expect(e.detail).toMatchObject({ code: expect.any(String), message: expect.any(String) });
    expect(c1.ws.readyState).toBe(WebSocket.OPEN);
  });

  it('start by non-host -> NOT_HOST with fixed message', async () => {
    await setup();
    const { t1 } = await twoPlayers('tictactoe');
    const c1 = await authed(t1);
    c1.send({ v: 1, type: 'start' });
    const e = await c1.waitFor((m) => m.type === 'error');
    expect(e).toMatchObject({ code: 'NOT_HOST', message: "Seul l'hôte peut faire cela." });
  });

  it('garbage, binary, and bad shapes -> BAD_MESSAGE, stays open', async () => {
    await setup();
    const c = await connect();
    c.send('not json');
    c.ws.send(Buffer.from([1, 2, 3]));
    c.send({ v: 1, type: 'start', extra: true });
    await tick();
    expect(c.msgs.filter((m) => m.code === 'BAD_MESSAGE')).toHaveLength(3);
    expect(c.ws.readyState).toBe(WebSocket.OPEN);
  });

  it('oversized (20 KiB) message closes the connection', async () => {
    await setup();
    const c = await connect();
    c.send(JSON.stringify({ v: 1, type: 'action', name: 'x', payload: 'a'.repeat(20 * 1024) }));
    expect(await c.closed).toBe(1009);
  });

  it('burst of 100 messages -> 4429', async () => {
    await setup();
    const c = await connect();
    for (let i = 0; i < 100; i++) c.send('x');
    expect(await c.closed).toBe(4429);
  });

  it('v: 2 -> PROTOCOL_VERSION + 4400', async () => {
    await setup();
    const c = await connect();
    c.send({ v: 2, type: 'start' });
    expect((await c.waitFor((m) => m.type === 'error')).code).toBe('PROTOCOL_VERSION');
    expect(await c.closed).toBe(4400);
  });

  it('frames received after the decision to close are ignored', async () => {
    await setup();
    const { code, t0, t1 } = await twoPlayers('tictactoe');
    const c0 = await authed(t0);
    const c1 = await authed(t1);
    c0.send({ v: 1, type: 'start' });
    await c0.waitFor((m) => m.type === 'view');
    await c1.waitFor((m) => m.type === 'view');
    c0.send({ v: 2, type: 'start' });
    c0.send({ v: 1, type: 'action', name: 'place', payload: { cell: 4 } });
    expect(await c0.closed).toBe(4400);
    await tick();
    expect(c1.msgs.filter((m) => m.type === 'view' && (m.view as { seq: number }).seq > 0)).toHaveLength(0);
    expect((await rooms.viewFor(t0))?.seq).toBe(0);
    expect(rooms.lobby(code).status).toBe('playing');
  });

  it('a token only acts on its own room', async () => {
    await setup();
    const A = await twoPlayers('tictactoe');
    const B = await twoPlayers('tictactoe');
    const a0 = await authed(A.t0);
    const b0 = await authed(B.t0);
    a0.send({ v: 1, type: 'start' });
    b0.send({ v: 1, type: 'start' });
    await a0.waitFor((m) => m.type === 'view');
    await b0.waitFor((m) => m.type === 'view');
    const before = b0.msgs.length;
    a0.send({ v: 1, type: 'action', name: 'place', payload: { cell: 4 } });
    await a0.waitFor((m) => m.type === 'view' && (m.view as { seq: number }).seq > 0);
    await tick();
    expect(b0.msgs.length).toBe(before);
    expect(rooms.lobby(B.code).status).toBe('playing');
  });

  it('reconnecting with the same token gets the current view; multiple tabs both receive updates', async () => {
    await setup();
    const { t0, t1 } = await twoPlayers('tictactoe');
    const c0 = await authed(t0);
    const c1 = await authed(t1);
    c0.send({ v: 1, type: 'start' });
    await c1.waitFor((m) => m.type === 'view');
    c0.send({ v: 1, type: 'action', name: 'place', payload: { cell: 0 } });
    await c1.waitFor((m) => m.type === 'view' && (m.view as { seq: number }).seq > 0);
    c1.ws.close();
    await c1.closed;
    const again = await connect();
    const tab = await connect();
    again.send(auth(t1));
    tab.send(auth(t1));
    const v = await again.waitFor((m) => m.type === 'view');
    await tab.waitFor((m) => m.type === 'view');
    expect((v.view as { me: string; seq: number }).me).toBe('1');
    expect((v.view as { seq: number }).seq).toBeGreaterThan(0);
    again.send({ v: 1, type: 'action', name: 'place', payload: { cell: 4 } });
    await tab.waitFor((m) => m.type === 'view' && (m.view as { seq: number }).seq > (v.view as { seq: number }).seq);
  });

  it('terminates connections that miss a pong', async () => {
    await setup();
    await wsh.close();
    wsh = attachWebSocket(srv, { rooms, config: { allowedOrigins: [ORIGIN] } as ServerConfig, pingIntervalMs: 40 });
    const c = await connect();
    c.ws.pong = () => {}; // never answer pings
    c.ws.on('ping', () => {});
    (c.ws as unknown as { _receiver: { removeAllListeners(e: string): void } })._receiver.removeAllListeners('ping');
    const code = await c.closed;
    expect(code).toBe(1006);
  });
});
