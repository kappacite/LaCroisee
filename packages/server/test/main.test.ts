import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import { pack } from '@webgames/sdk/cli';
import { startServer, type RunningServer } from '../src/main.js';
import { createSqliteStore } from '../src/store/sqlite.js';
import type { RoomRecord } from '../src/store/types.js';
import type { ServerConfig } from '../src/config.js';

const runnerPath = inject('runnerPath');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wg-main-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
const DAY = 86_400_000;

let tttZip: Buffer;
beforeAll(async () => {
  const { zipPath } = await pack(fileURLToPath(new URL('../../sdk/test/fixtures/tictactoe', import.meta.url)), { outDir: root, skipChecks: true });
  tttZip = fs.readFileSync(zipPath);
});

let dataDir: string;
let running: RunningServer | undefined;
const quiet = () => {};
const cfg = (over: Partial<ServerConfig> = {}): ServerConfig => ({
  port: 0, host: '127.0.0.1', dataDir, adminToken: 'a'.repeat(40), allowedOrigins: ['http://localhost'], purgeAfterDays: 7, webDir: null, trustProxy: false, bundledPluginsDir: null, ...over,
});
const start = async (over: Partial<ServerConfig> = {}) => (running = await startServer(cfg(over), { runnerPath, log: quiet }));
afterEach(async () => {
  await running?.close();
  running = undefined;
});
const fresh = () => {
  dataDir = fs.mkdtempSync(path.join(root, 'd-'));
};
const room = (code: string, status: RoomRecord['status'], updatedAt: number): RoomRecord => ({
  code, pluginId: 'p', pluginVersion: '1.0.0', status, seed: 's', match: null, result: null, source: 'human', createdAt: updatedAt, updatedAt,
});

describe('startServer', () => {
  it('serves the catalog and frees the port on close', async () => {
    fresh();
    const s = await start();
    const res = await fetch(`${s.url}/api/catalog`);
    expect(res.status).toBe(200);
    const port = Number(new URL(s.url).port);
    await s.close();
    await s.close(); // idempotent
    running = await startServer(cfg({ port }), { runnerPath, log: quiet });
    expect(new URL(running.url).port).toBe(String(port));
  });

  it('logs webDir (null when absent) and warns when the site is missing', async () => {
    fresh();
    const logs: [string, string, Record<string, unknown> | undefined][] = [];
    running = await startServer(cfg(), { runnerPath, log: (l, m, d) => void logs.push([l, m, d]) });
    expect(logs.find((l) => l[1] === 'serveur démarré')![2]).toMatchObject({ webDir: null });
    expect(logs).toContainEqual(['warn', "site web absent : seule l'API répond", undefined]);
  });

  it('installs inbox zips, deletes them; rejects bad ones', async () => {
    fresh();
    const inbox = path.join(dataDir, 'inbox');
    fs.mkdirSync(inbox, { recursive: true });
    fs.writeFileSync(path.join(inbox, 'a.zip'), tttZip);
    fs.writeFileSync(path.join(inbox, 'b.zip'), 'not a zip');
    const s = await start();
    expect(fs.readdirSync(inbox).sort()).toEqual(['b.zip.rejected']);
    const cat = (await (await fetch(`${s.url}/api/catalog`)).json()) as unknown;
    expect(JSON.stringify(cat)).toContain('tictactoe');
  });

  it('bundled plugins are idempotent across restarts', async () => {
    fresh();
    const bundled = fs.mkdtempSync(path.join(root, 'b-'));
    fs.writeFileSync(path.join(bundled, 'a.zip'), tttZip);
    const logs: string[] = [];
    const log = (l: string, m: string) => void (l === 'warn' && !m.startsWith('site web') && logs.push(m));
    for (let i = 0; i < 2; i++) {
      const s = (running = await startServer(cfg({ bundledPluginsDir: bundled }), { runnerPath, log }));
      expect(JSON.stringify(await (await fetch(`${s.url}/api/catalog`)).json())).toContain('tictactoe');
      await s.close();
      running = undefined;
    }
    expect(logs).toEqual([]);
    expect(fs.readdirSync(bundled)).toEqual(['a.zip']);
  });

  it('purges old non-finished rooms at startup, keeps finished', async () => {
    fresh();
    const now = Date.now();
    const pre = createSqliteStore(path.join(dataDir, 'webgames.db'));
    pre.createRoom(room('OLDPLY', 'playing', now - 8 * DAY));
    pre.createRoom(room('OLDFIN', 'finished', now - 8 * DAY));
    pre.createRoom(room('NEWPLY', 'playing', now - DAY));
    pre.close();
    const s = await startServer(cfg(), { runnerPath, log: quiet, now: () => now });
    await s.close();
    const post = createSqliteStore(path.join(dataDir, 'webgames.db'));
    expect(post.getRoom('OLDPLY')).toBeUndefined();
    expect(post.getRoom('OLDFIN')).toBeDefined();
    expect(post.getRoom('NEWPLY')).toBeDefined();
    post.close();
  });

  it('rejects when the port is taken', async () => {
    fresh();
    const s = await start();
    const port = Number(new URL(s.url).port);
    expect(port).toBeGreaterThan(0);
    const dir2 = fs.mkdtempSync(path.join(root, 'd-'));
    await expect(startServer(cfg({ port, dataDir: dir2 }), { runnerPath, log: quiet })).rejects.toThrow(/EADDRINUSE/);
  });
});
