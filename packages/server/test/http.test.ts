import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { pack } from '@webgames/sdk/cli';
import { createRegistry, type PluginRegistry } from '../src/plugins/registry.js';
import { createRoomService } from '../src/rooms/rooms.js';
import { createHttpServer } from '../src/http/server.js';
import { createMemoryStore } from '../src/store/memory.js';
import type { ServerConfig } from '../src/config.js';

const runnerPath = inject('runnerPath');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wg-http-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
const TOKEN = 'a'.repeat(40);

let tttZip: Buffer;
beforeAll(async () => {
  const { zipPath } = await pack(fileURLToPath(new URL('../../sdk/test/fixtures/tictactoe', import.meta.url)), { outDir: root, skipChecks: true });
  tttZip = fs.readFileSync(zipPath);
});

let reg: PluginRegistry;
let srv: http.Server;
let base: string;
let logs: unknown[];
afterEach(async () => {
  srv?.closeAllConnections();
  await new Promise((r) => srv?.close(r));
  await reg?.dispose();
});
async function setup(install = true, trustProxy = false) {
  const store = createMemoryStore();
  reg = createRegistry({ dataDir: fs.mkdtempSync(path.join(root, 'd-')), store, runnerPath });
  if (install) await reg.install(tttZip);
  const config: ServerConfig = { port: 0, host: '127.0.0.1', dataDir: root, adminToken: TOKEN, allowedOrigins: ['http://localhost'], purgeAfterDays: 7, webDir: null, trustProxy, bundledPluginsDir: null };
  logs = [];
  srv = createHttpServer({ config, registry: reg, rooms: createRoomService({ store, registry: reg }), log: (...a) => logs.push(a) });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
}
const json = (body: unknown, extra: Record<string, string> = {}) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...extra },
  body: JSON.stringify(body),
});
const admin = { authorization: `Bearer ${TOKEN}` };

describe('public API', () => {
  it('catalog + security headers', async () => {
    await setup();
    const r = await fetch(`${base}/api/catalog`);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('referrer-policy')).toBe('no-referrer');
    expect(((await r.json()) as { id: string }[]).map((m) => m.id)).toEqual(['tictactoe']);
  });

  it('create / join / lobby', async () => {
    await setup();
    const c = await fetch(`${base}/api/rooms`, json({ pluginId: 'tictactoe', name: 'Alice' }));
    expect(c.status).toBe(201);
    const { code, token, seat } = (await c.json()) as { code: string; token: string; seat: string };
    expect(token).toBeTruthy();
    expect(seat).toBe('0');
    const j = await fetch(`${base}/api/rooms/${code.toLowerCase()}/join`, json({ name: 'Bob' }));
    expect(j.status).toBe(200);
    const l = (await (await fetch(`${base}/api/rooms/${code}`)).json()) as { players: unknown[] };
    expect(l.players).toHaveLength(2);
  });

  it('errors: invalid name 400, unknown room 404, bad json 400, bad body 400, 415, 405, 404', async () => {
    await setup();
    expect((await fetch(`${base}/api/rooms`, json({ pluginId: 'tictactoe', name: '' }))).status).toBe(400);
    expect((await fetch(`${base}/api/rooms`, json({ pluginId: 'nope', name: 'A' }))).status).toBe(404);
    expect((await fetch(`${base}/api/rooms`, json({ pluginId: 1 }))).status).toBe(400);
    expect((await fetch(`${base}/api/rooms/ZZZZZZZZ`)).status).toBe(404);
    expect((await fetch(`${base}/api/rooms/ZZZZZZZZ/join`, json({ name: 'A' }))).status).toBe(404);
    const bad = await fetch(`${base}/api/rooms`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{nope' });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: { code: string } }).error.code).toBe('BAD_REQUEST');
    expect((await fetch(`${base}/api/rooms`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })).status).toBe(415);
    expect((await fetch(`${base}/api/catalog`, { method: 'DELETE' })).status).toBe(405);
    expect((await fetch(`${base}/nothing`)).status).toBe(404);
    expect((await fetch(`${base}/api/rooms/%E0%A4%A`)).status).toBe(404);
  });

  it('room errors carry a fixed message, never the internal one', async () => {
    await setup();
    const r = await fetch(`${base}/api/rooms/ZZZZZZZZ`);
    const body = (await r.json()) as { error: { code: string; message: string } };
    expect(body.error).toEqual({ code: 'NO_SUCH_ROOM', message: 'Salon introuvable.' });
  });

  it('oversized JSON body -> 413', async () => {
    await setup();
    const r = await fetch(`${base}/api/rooms`, json({ pluginId: 'tictactoe', name: 'x'.repeat(20 * 1024) }));
    expect(r.status).toBe(413);
  });
});

describe('plugin files', () => {
  it('serves client/ with CSP, refuses everything else', async () => {
    await setup();
    const r = await fetch(`${base}/plugins/tictactoe/1.0.0/client/index.html`);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(r.headers.get('content-security-policy')).toContain("connect-src 'none'");
    expect(r.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(r.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
    expect(r.headers.get('access-control-allow-origin')).toBe('*');
    expect(r.headers.get('content-security-policy')).toContain('sandbox allow-scripts');
    await r.text();
    for (const p of ['server/rules.js', 'manifest.json', '..%2fmanifest.json', 'client/%2e%2e/manifest.json', 'client/nope.js', 'client']) {
      expect((await fetch(`${base}/plugins/tictactoe/1.0.0/${p}`)).status, p).toBe(404);
    }
    expect((await fetch(`${base}/plugins/nope/1.0.0/client/index.html`)).status).toBe(404);
    const thumb = reg.get('tictactoe', '1.0.0')!.manifest.thumbnail;
    expect((await fetch(`${base}/plugins/tictactoe/1.0.0/${thumb}`)).status).toBe(200);
  });
});

describe('plugin files streaming', () => {
  it('closes the read stream when the client aborts', async () => {
    await setup();
    fs.writeFileSync(path.join(reg.pluginDir('tictactoe', '1.0.0'), 'client', 'big.js'), Buffer.alloc(20 * 1024 * 1024, 97));
    const streams: fs.ReadStream[] = [];
    const orig = fs.createReadStream;
    const spy = vi.spyOn(fs, 'createReadStream').mockImplementation(((...a: Parameters<typeof orig>) => {
      const s = orig(...a);
      streams.push(s);
      return s;
    }) as typeof orig);
    try {
      const r = await fetch(`${base}/plugins/tictactoe/1.0.0/client/big.js`);
      const reader = r.body!.getReader();
      await reader.read();
      await reader.cancel();
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline && !streams.every((s) => s.destroyed)) await new Promise((r2) => setTimeout(r2, 20));
      expect(streams).toHaveLength(1);
      expect(streams[0]!.destroyed).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('admin', () => {
  it('upload then catalog; list; patch status', async () => {
    await setup(false);
    const up = await fetch(`${base}/api/admin/plugins`, { method: 'POST', headers: { ...admin, 'content-type': 'application/zip' }, body: new Uint8Array(tttZip) });
    expect(up.status).toBe(201);
    expect(((await (await fetch(`${base}/api/catalog`)).json()) as unknown[]).length).toBe(1);
    const l = await fetch(`${base}/api/admin/plugins`, { headers: admin });
    expect(((await l.json()) as unknown[]).length).toBe(1);
    const patch = (v: string, st: string) =>
      fetch(`${base}/api/admin/plugins/tictactoe/${v}`, { method: 'PATCH', headers: { ...admin, 'content-type': 'application/json' }, body: JSON.stringify({ status: st }) });
    expect((await patch('1.0.0', 'disabled')).status).toBe(200);
    expect(((await (await fetch(`${base}/api/catalog`)).json()) as unknown[]).length).toBe(0);
    expect((await patch('1.0.0', 'x')).status).toBe(400);
    expect((await patch('9.9.9', 'active')).status).toBe(404);
    const del = (v: string, h: Record<string, string> = admin) => fetch(`${base}/api/admin/plugins/tictactoe/${v}`, { method: 'DELETE', headers: h });
    expect((await del('1.0.0', {})).status).toBe(401);
    const d = await del('1.0.0');
    expect(d.status).toBe(200);
    expect(await d.json()).toEqual({ id: 'tictactoe', version: '1.0.0', closedRooms: 0 });
    expect(((await (await fetch(`${base}/api/admin/plugins`, { headers: admin })).json()) as unknown[]).length).toBe(0);
    expect((await del('1.0.0')).status).toBe(404);
    expect((await patch('1.0.0', 'active')).status).toBe(404);
  });

  it('invalid zip -> 422 with errors', async () => {
    await setup(false);
    const r = await fetch(`${base}/api/admin/plugins`, { method: 'POST', headers: { ...admin, 'content-type': 'application/zip' }, body: new Uint8Array(Buffer.from('not a zip')) });
    expect(r.status).toBe(422);
    const b = (await r.json()) as { error: { code: string }; errors: string[] };
    expect(b.error.code).toBe('INVALID_ZIP');
    expect(b.errors.length).toBeGreaterThan(0);
  });

  it('no / wrong token -> 401, and 6th failure -> 429 even with the right token', async () => {
    await setup();
    expect((await fetch(`${base}/api/admin/plugins`)).status).toBe(401);
    for (let i = 0; i < 4; i++) expect((await fetch(`${base}/api/admin/plugins`, { headers: { authorization: 'Bearer wrong' } })).status).toBe(401);
    expect((await fetch(`${base}/api/admin/plugins`, { headers: { authorization: 'Bearer wrong' } })).status).toBe(429);
    expect((await fetch(`${base}/api/admin/plugins`, { headers: admin })).status).toBe(429);
  });

  it('trustProxy: rate limit keyed on the last X-Forwarded-For entry; ignored otherwise', async () => {
    const fail = (xff: string) => fetch(`${base}/api/admin/plugins`, { headers: { authorization: 'Bearer wrong', 'x-forwarded-for': xff } });
    await setup(true, true);
    for (let i = 0; i < 5; i++) expect((await fail('1.1.1.1, 2.2.2.2')).status).toBe(401);
    expect((await fail('1.1.1.1, 3.3.3.3')).status).toBe(401);
    expect((await fail('1.1.1.1, 2.2.2.2')).status).toBe(429);
    await srv.close();
    await setup(true, false);
    for (let i = 0; i < 5; i++) expect((await fail(`9.9.9.${i}`)).status).toBe(401);
    expect((await fail('8.8.8.8')).status).toBe(429);
  });

  it('11 MiB upload -> 413', async () => {
    await setup();
    const r = await fetch(`${base}/api/admin/plugins`, { method: 'POST', headers: { ...admin, 'content-type': 'application/zip' }, body: new Uint8Array(11 * 1024 * 1024) });
    expect(r.status).toBe(413);
  });

  it('unexpected errors -> generic 500, no leak', async () => {
    await setup();
    reg.list = () => {
      throw new Error('secret-detail');
    };
    const r = await fetch(`${base}/api/admin/plugins`, { headers: admin });
    expect(r.status).toBe(500);
    const t = await r.text();
    expect(t).not.toContain('secret-detail');
    expect(JSON.parse(t).error.code).toBe('INTERNAL');
    expect(logs.length).toBe(1);
  });
});
