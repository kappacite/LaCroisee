import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import { pack, runReplay } from '@webgames/sdk/cli';
import { runExport } from '../src/export.js';
import { startServer, type RunningServer } from '../src/main.js';
import type { ServerConfig } from '../src/config.js';

const runnerPath = inject('runnerPath');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wg-e2e-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
const ORIGIN = 'http://localhost:5173';
const ADMIN = 'a'.repeat(40);
const TTT_DIR = fileURLToPath(new URL('../../sdk/test/fixtures/tictactoe', import.meta.url));

const packDir = async (dir: string) => fs.readFileSync((await pack(dir, { outDir: root, skipChecks: true })).zipPath);
// inside the package so the copy resolves @webgames/sdk from server/node_modules
const TTT11_DIR = fileURLToPath(new URL('./.tmp-test-ttt11', import.meta.url));
afterAll(() => fs.rmSync(TTT11_DIR, { recursive: true, force: true }));
let tttZip: Buffer;
let ttt11Zip: Buffer;
let secretZip: Buffer;
beforeAll(async () => {
  tttZip = await packDir(TTT_DIR);
  const copy = TTT11_DIR;
  fs.cpSync(TTT_DIR, copy, { recursive: true, filter: (f) => !f.includes('node_modules') });
  const mf = path.join(copy, 'manifest.json');
  fs.writeFileSync(mf, fs.readFileSync(mf, 'utf8').replace('"1.0.0"', '"1.1.0"'));
  ttt11Zip = await packDir(copy);
  secretZip = await packDir(fileURLToPath(new URL('./fixtures/secret', import.meta.url)));
});

type Msg = { v: number; type: string; [k: string]: unknown };
interface View { me: string; seq: number; view: Record<string, unknown>; result?: unknown }
interface Client {
  msgs: Msg[];
  send(m: unknown): void;
  views(): View[];
  waitView(pred: (v: View) => boolean): Promise<View>;
}

let dataDir: string;
let running: RunningServer | undefined;
const sockets: WebSocket[] = [];
const cfg = (): ServerConfig => ({ port: 0, host: '127.0.0.1', dataDir, adminToken: ADMIN, allowedOrigins: [ORIGIN], purgeAfterDays: 7, webDir: null, trustProxy: false, bundledPluginsDir: null });
const boot = async () => (running = await startServer(cfg(), { runnerPath, log: () => {} }));
const fresh = async () => {
  dataDir = fs.mkdtempSync(path.join(root, 'd-'));
  return boot();
};
afterEach(async () => {
  for (const s of sockets.splice(0)) s.terminate();
  await running?.close();
  running = undefined;
});

const upload = (s: RunningServer, zip: Buffer) =>
  fetch(`${s.url}/api/admin/plugins`, { method: 'POST', headers: { authorization: `Bearer ${ADMIN}`, 'content-type': 'application/zip' }, body: zip });
const post = async (url: string, body: unknown) => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, json: (await r.json()) as { code: string; token: string; seat: string } };
};
const create = (s: RunningServer, pluginId: string, name: string) => post(`${s.url}/api/rooms`, { pluginId, name });
const lobbyOf = async (s: RunningServer, code: string) =>
  ((await (await fetch(`${s.url}/api/rooms/${code}`)).json()) as { plugin: { version: string }; status: string });

async function connect(s: RunningServer, token: string): Promise<Client> {
  const ws = new WebSocket(s.url.replace(/^http/, 'ws') + '/ws', { headers: { origin: ORIGIN } });
  sockets.push(ws);
  const msgs: Msg[] = [];
  const waiters: { pred: (v: View) => boolean; res: (v: View) => void }[] = [];
  ws.on('message', (d) => {
    const m = JSON.parse(d.toString()) as Msg;
    msgs.push(m);
    if (m.type === 'view') for (const w of [...waiters]) if (w.pred(m.view as View)) { waiters.splice(waiters.indexOf(w), 1); w.res(m.view as View); }
  });
  await new Promise<void>((res, rej) => { ws.once('open', () => res()); ws.once('error', rej); });
  ws.send(JSON.stringify({ v: 1, type: 'auth', token }));
  const views = () => msgs.filter((m) => m.type === 'view').map((m) => m.view as View);
  return {
    msgs,
    send: (m) => ws.send(JSON.stringify(m)),
    views,
    waitView: (pred) => {
      const f = views().find(pred);
      return f ? Promise.resolve(f) : new Promise((res) => waiters.push({ pred, res }));
    },
  };
}
const act = (c: Client, name: string, payload: unknown) => c.send({ v: 1, type: 'action', name, payload });

async function twoPlayers(s: RunningServer, game: string) {
  const a = await create(s, game, 'Alice');
  expect(a.status).toBe(201);
  const b = await post(`${s.url}/api/rooms/${a.json.code}/join`, { name: 'Bob' });
  return { code: a.json.code, ta: a.json.token, tb: b.json.token };
}
async function tttGame(s: RunningServer) {
  const { code, ta, tb } = await twoPlayers(s, 'tictactoe');
  const A = await connect(s, ta);
  const B = await connect(s, tb);
  return { code, A, B };
}

describe('end to end', { timeout: 30_000 }, () => {
  it('full game via HTTP + WS to a win, final view with result for both; export is replayable', async () => {
    const s = await fresh();
    expect((await upload(s, tttZip)).status).toBe(201);
    const { A, B } = await tttGame(s);
    A.send({ v: 1, type: 'start' });
    await A.waitView((v) => v.seq === 0);
    await B.waitView((v) => v.seq === 0);
    const moves: [Client, number][] = [[A, 0], [B, 3], [A, 1], [B, 4], [A, 2]];
    for (const [i, [c, cell]] of moves.entries()) {
      act(c, 'place', { cell });
      await A.waitView((v) => v.seq === i + 1);
      await B.waitView((v) => v.seq === i + 1);
    }
    for (const c of [A, B]) {
      const last = c.views().at(-1)!;
      expect(last.result).toMatchObject({ winners: ['0'] });
    }
    // export -> replay
    await s.close();
    const out = path.join(root, 'export.jsonl');
    expect(await runExport({ dataDir, pluginId: 'tictactoe', out })).toBe(1);
    const rec = JSON.parse(fs.readFileSync(out, 'utf8').trim()) as { plugin: { version: string }; actions: unknown[]; result: unknown };
    expect(rec.plugin).toMatchObject({ id: 'tictactoe', version: '1.0.0' });
    expect(rec.actions).toHaveLength(5);
    const replayOut = path.join(root, 'replay.out');
    await runReplay({ pluginDir: TTT_DIR, records: out, out: replayOut });
    expect(fs.readFileSync(replayOut, 'utf8').length).toBeGreaterThan(0);
  });

  it('survives a restart mid-game (secret) and keeps hidden info hidden throughout', async () => {
    let s = await fresh();
    expect((await upload(s, secretZip)).status).toBe(201);
    const { ta, tb } = await twoPlayers(s, 'secret');
    let A = await connect(s, ta);
    let B = await connect(s, tb);
    const allA: Msg[] = [];
    const allB: Msg[] = [];
    A.send({ v: 1, type: 'start' });
    const a0 = await A.waitView((v) => v.seq === 0);
    const b0 = await B.waitView((v) => v.seq === 0);
    // A guesses something that is not B's secret
    act(A, 'guess', { n: b0.view.mySecret === 1 ? 2 : 1 });
    const a1 = await A.waitView((v) => v.seq === 1);
    await B.waitView((v) => v.seq === 1);
    allA.push(...A.msgs);
    allB.push(...B.msgs);

    await s.close();
    s = await boot();
    A = await connect(s, ta);
    B = await connect(s, tb);
    const a1b = await A.waitView(() => true);
    const b1b = await B.waitView(() => true);
    expect(a1b).toEqual(a1);
    expect(b1b.seq).toBe(1);
    expect(a0.view.mySecret).toBe(a1b.view.mySecret);

    // B (active) wins by guessing A's secret, which B learns only in this test via A's own view
    act(B, 'guess', { n: a1b.view.mySecret });
    const fa = await A.waitView((v) => v.result !== undefined);
    const fb = await B.waitView((v) => v.result !== undefined);
    expect(fa.result).toMatchObject({ winners: ['1'] });
    expect(fb.result).toMatchObject({ winners: ['1'] });
    allA.push(...A.msgs);
    allB.push(...B.msgs);

    for (const [msgs, seat] of [[allA, '0'], [allB, '1']] as const) {
      const views = msgs.filter((m) => m.type === 'view').map((m) => m.view as View);
      expect(views.length).toBeGreaterThanOrEqual(3);
      for (const v of views) {
        expect(v.me).toBe(seat);
        expect(Object.keys(v.view).sort()).toEqual(['guesses', 'mySecret']);
      }
      expect(JSON.stringify(msgs)).not.toContain('secrets');
    }
    // B's secret never appears as a mySecret in A's messages
    expect(allA.filter((m) => m.type === 'view').every((m) => (m.view as View).view.mySecret === a0.view.mySecret)).toBe(true);
  });

  it('a running game stays on its pinned version after an upgrade; new rooms use the new one', async () => {
    const s = await fresh();
    await upload(s, tttZip);
    const { code, A, B } = await tttGame(s);
    A.send({ v: 1, type: 'start' });
    await B.waitView((v) => v.seq === 0);
    expect((await upload(s, ttt11Zip)).status).toBe(201);
    expect((await lobbyOf(s, code)).plugin.version).toBe('1.0.0');
    act(A, 'place', { cell: 0 });
    await B.waitView((v) => v.seq === 1); // still playable
    expect((await lobbyOf(s, code)).plugin.version).toBe('1.0.0');
    const fresh2 = await create(s, 'tictactoe', 'Carol');
    expect((await lobbyOf(s, fresh2.json.code)).plugin.version).toBe('1.1.0');
  });
});
