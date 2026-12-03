import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createHttpServer } from '../src/http/server.js';
import { createMemoryStore } from '../src/store/memory.js';
import { createRoomService } from '../src/rooms/rooms.js';
import type { PluginRegistry } from '../src/plugins/registry.js';
import type { ServerConfig } from '../src/config.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wg-web-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
const webDir = path.join(root, 'dist');
fs.mkdirSync(path.join(webDir, 'assets'), { recursive: true });
fs.writeFileSync(path.join(webDir, 'index.html'), '<!doctype html><title>wg</title>');
fs.writeFileSync(path.join(webDir, 'favicon.svg'), '<svg/>');
fs.writeFileSync(path.join(webDir, 'assets', 'a.js'), 'console.log(1)');
fs.writeFileSync(path.join(root, 'secret.txt'), 'secret');

let srv: http.Server;
let base: string;
afterEach(async () => {
  srv.closeAllConnections();
  await new Promise((r) => srv.close(r));
});
async function setup(dir: string | null) {
  const store = createMemoryStore();
  const registry = { catalog: () => [] } as unknown as PluginRegistry;
  const config: ServerConfig = { port: 0, host: '127.0.0.1', dataDir: root, adminToken: 'a'.repeat(40), allowedOrigins: ['http://localhost'], purgeAfterDays: 7, webDir: dir, trustProxy: false, bundledPluginsDir: null };
  srv = createHttpServer({ config, registry, rooms: createRoomService({ store, registry }), log: () => undefined });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
}
/** fetch() normalises `..`; send the raw request target instead. */
const raw = (target: string) =>
  new Promise<number>((resolve, reject) => {
    const { port } = srv.address() as AddressInfo;
    http.get({ host: '127.0.0.1', port, path: target }, (r) => (r.resume(), resolve(r.statusCode ?? 0))).on('error', reject);
  });

describe('web site', () => {
  it('serves index.html with the site CSP', async () => {
    await setup(webDir);
    const r = await fetch(`${base}/`);
    expect(r.status).toBe(200);
    expect(await r.text()).toContain('<title>wg</title>');
    expect(r.headers.get('cache-control')).toBe('no-cache');
    expect(r.headers.get('content-security-policy')).toContain("frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('referrer-policy')).toBe('no-referrer');
  });
  it('falls back to index.html for SPA routes', async () => {
    await setup(webDir);
    const r = await fetch(`${base}/r/ABCD2345`);
    expect(r.status).toBe(200);
    expect(await r.text()).toContain('<title>wg</title>');
  });
  it('serves assets as immutable, other files for an hour', async () => {
    await setup(webDir);
    const a = await fetch(`${base}/assets/a.js`);
    expect(await a.text()).toBe('console.log(1)');
    expect(a.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(a.headers.get('content-type')).toContain('text/javascript');
    expect((await fetch(`${base}/favicon.svg`)).headers.get('cache-control')).toBe('public, max-age=3600');
  });
  it('404s on a missing asset, traversal and bad encoding', async () => {
    await setup(webDir);
    expect((await fetch(`${base}/assets/nope.js`)).status).toBe(404);
    expect(await raw('/assets/../../secret.txt')).toBe(404);
    expect(await raw('/%2e%2e/secret.txt')).toBe(404);
    expect(await raw('/assets/%2e%2e/%2e%2e/secret.txt')).toBe(404);
    expect(await raw('/%zz')).toBe(404);
  });
  it('does not serve directories', async () => {
    await setup(webDir);
    expect(await (await fetch(`${base}/assets`)).text()).toContain('<title>wg</title>');
    expect((await fetch(`${base}/assets/`)).status).toBe(404);
  });
  it('leaves /api untouched and does not SPA-fallback it', async () => {
    await setup(webDir);
    expect(await (await fetch(`${base}/api/catalog`)).json()).toEqual([]);
    for (const p of ['/api', '/api/nope', '/plugins', '/ws', '/ws/x']) expect((await fetch(`${base}${p}`)).status).toBe(404);
    expect((await fetch(`${base}/`, { method: 'POST' })).status).toBe(404);
  });
  it('HEAD / is 200 without a body', async () => {
    await setup(webDir);
    const r = await fetch(`${base}/`, { method: 'HEAD' });
    expect(r.status).toBe(200);
    expect(await r.text()).toBe('');
  });
  it('webDir null: no site, API still answers', async () => {
    await setup(null);
    expect((await fetch(`${base}/`)).status).toBe(404);
    expect((await fetch(`${base}/api/catalog`)).status).toBe(200);
  });
});
