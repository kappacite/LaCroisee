import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yazl from 'yazl';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import { pack } from '@webgames/sdk/cli';
import { readPluginZip } from '@webgames/sdk/plugin-zip';
import { InstallError } from '../src/plugins/installer.js';
import { createRegistry, type PluginRegistry } from '../src/plugins/registry.js';
import { createMemoryStore } from '../src/store/memory.js';

const runnerPath = inject('runnerPath');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wg-plugins-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

let files: Map<string, Buffer>;
let manifest: Record<string, unknown>;
let tttZip: Buffer;
beforeAll(async () => {
  const fixture = fileURLToPath(new URL('../../sdk/test/fixtures/tictactoe', import.meta.url));
  const { zipPath } = await pack(fixture, { outDir: root, skipChecks: true });
  tttZip = fs.readFileSync(zipPath);
  const z = await readPluginZip(tttZip);
  files = z.files;
  manifest = z.manifest as unknown as Record<string, unknown>;
});

function build(entries: [string, Buffer | string][]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const z = new yazl.ZipFile();
    for (const [n, c] of entries) z.addBuffer(Buffer.from(c), n, { forceZip64Format: false });
    const chunks: Buffer[] = [];
    z.outputStream.on('data', (c: Buffer) => chunks.push(c)).on('end', () => resolve(Buffer.concat(chunks))).on('error', reject);
    z.end();
  });
}
/** tictactoe variant with manifest overrides and optional rules replacement */
const variant = (over: Record<string, unknown>, rules?: string) =>
  build([...files].map(([n, c]) => [n, n === 'manifest.json' ? JSON.stringify({ ...manifest, ...over }) : n === 'server/rules.js' && rules ? rules : c]));

let dataDir: string;
let reg: PluginRegistry;
const store = () => createMemoryStore();
const mk = (s = store()) => (reg = createRegistry({ dataDir, store: s, runnerPath }));
const fresh = () => {
  dataDir = fs.mkdtempSync(path.join(root, 'd-'));
  return mk();
};
afterEach(async () => {
  await reg?.dispose();
});
const codeOf = (p: Promise<unknown>) =>
  p.then(() => 'OK', (e: unknown) => (e instanceof InstallError ? e.code : `other: ${String(e)}`));
const pluginsLeft = () => (fs.existsSync(path.join(dataDir, 'plugins')) ? fs.readdirSync(path.join(dataDir, 'plugins')) : []);

describe('plugin registry', () => {
  it('installs and exposes the plugin', async () => {
    const s = store();
    dataDir = fs.mkdtempSync(path.join(root, 'd-'));
    mk(s);
    const rec = await reg.install(tttZip);
    expect(rec.status).toBe('active');
    expect(reg.catalog().map((m) => m.id)).toEqual(['tictactoe']);
    expect(fs.existsSync(path.join(reg.pluginDir('tictactoe', '1.0.0'), 'server/rules.js'))).toBe(true);
    expect(s.listPlugins()).toHaveLength(1);
    expect(pluginsLeft()).toEqual(['tictactoe']);
  });

  it('is idempotent for same zip, rejects different content for same version', async () => {
    fresh();
    const a = await reg.install(tttZip);
    expect(await reg.install(tttZip)).toEqual(a);
    expect(await codeOf(reg.install(await variant({ description: 'autre' })))).toBe('ALREADY_INSTALLED');
  });

  it('keeps old versions and serves the latest; disabling falls back', async () => {
    fresh();
    await reg.install(tttZip);
    await reg.install(await variant({ version: '1.1.0' }));
    expect(reg.catalog()[0]?.version).toBe('1.1.0');
    expect(reg.latest('tictactoe')?.version).toBe('1.1.0');
    expect(reg.get('tictactoe', '1.0.0')).toBeDefined();
    reg.setStatus('tictactoe', '1.1.0', 'disabled');
    expect(reg.catalog()[0]?.version).toBe('1.0.0');
    expect(fs.existsSync(reg.pluginDir('tictactoe', '1.1.0'))).toBe(true);
    // disabled versions still get a sandbox (pinned games)
    const sb = reg.sandbox('tictactoe', '1.1.0');
    expect(reg.sandbox('tictactoe', '1.1.0')).toBe(sb);
    expect(await sb.createMatch(2, 's')).toBeDefined();
    expect(() => reg.sandbox('tictactoe', '9.9.9')).toThrow();
  });

  it.each(['^2.0.0', '*', '', 'x', '>=0.0.0', '1.x || *'])('rejects engineApi %j', async (engineApi) => {
    fresh();
    expect(await codeOf(reg.install(await variant({ engineApi })))).toBe('INCOMPATIBLE_ENGINE');
    expect(pluginsLeft()).toEqual([]);
  });

  it('rejects rules that throw in setup and leaves nothing behind', async () => {
    fresh();
    const bad = await variant({}, 'export default { setup() { throw new Error("boom"); }, actions: {}, playerView: (s) => s };');
    expect(await codeOf(reg.install(bad))).toBe('RULES_FAILED');
    expect(pluginsLeft()).toEqual([]);
    expect(reg.list()).toEqual([]);
  });

  it('rejects unsafe zips (zip-slip) and fs conflicts, writing nothing', async () => {
    fresh();
    const slip = await build([...files].map(([n, c]): [string, Buffer] => [n === 'thumbnail.svg' ? 'xx/evil.js' : n, c]));
    const ph = Buffer.from('xx/evil.js');
    for (let i = slip.indexOf(ph); i >= 0; i = slip.indexOf(ph, i + 1)) Buffer.from('../evil.js').copy(slip, i);
    expect(await codeOf(reg.install(slip))).toBe('INVALID_ZIP');
    const clash = await build([...files, ['a.js', 'x'], ['a.js/b.js', 'x']]);
    expect(await codeOf(reg.install(clash))).toBe('INVALID_ZIP');
    expect(pluginsLeft()).toEqual([]);
  });

  it('recovers a leftover directory from a crashed install', async () => {
    fresh();
    fs.mkdirSync(path.join(dataDir, 'plugins/tictactoe/1.0.0'), { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'plugins/tictactoe/1.0.0/stale.txt'), 'x');
    await reg.install(tttZip);
    expect(fs.existsSync(path.join(reg.pluginDir('tictactoe', '1.0.0'), 'stale.txt'))).toBe(false);
  });

  it('serialises concurrent installs', async () => {
    fresh();
    const [a, b] = await Promise.all([reg.install(tttZip), reg.install(tttZip)]);
    expect(a).toEqual(b);
    expect(reg.list()).toHaveLength(1);
  });

  it('reloads from the same dataDir and store', async () => {
    const s = store();
    dataDir = fs.mkdtempSync(path.join(root, 'd-'));
    mk(s);
    await reg.install(tttZip);
    await reg.install(await variant({ version: '1.1.0' }));
    const before = reg.catalog();
    await reg.dispose();
    mk(s);
    expect(reg.catalog()).toEqual(before);
  });

  it('removes a version: files, list, catalog, its unfinished rooms; bundled re-install keeps it removed; admin upload revives it', async () => {
    const s = store();
    dataDir = fs.mkdtempSync(path.join(root, 'd-'));
    mk(s);
    await reg.install(tttZip);
    await reg.sandbox('tictactoe', '1.0.0').createMatch(2, 's');
    const room = { code: 'R', pluginId: 'tictactoe', pluginVersion: '1.0.0', seed: 's', match: null, result: null, source: 'human', createdAt: 1, updatedAt: 1 } as const;
    s.createRoom({ ...room, status: 'lobby' });
    s.createRoom({ ...room, code: 'F', status: 'finished' });
    expect(await reg.remove('tictactoe', '1.0.0')).toBe(1);
    expect(reg.list()).toEqual([]);
    expect(reg.catalog()).toEqual([]);
    expect(pluginsLeft()).toEqual([]);
    expect(() => reg.sandbox('tictactoe', '1.0.0')).toThrow();
    expect([s.getRoom('R'), s.getRoom('F')].map(Boolean)).toEqual([false, true]);
    // jeux embarqués / inbox : la même archive ne fait pas revenir le jeu
    expect((await reg.install(tttZip)).status).toBe('removed');
    expect(reg.catalog()).toEqual([]);
    // un autre contenu sous la même version est refusé
    expect(await codeOf(reg.install(await variant({ description: 'autre' }), true))).toBe('ALREADY_INSTALLED');
    // envoi par l'admin : réinstallé
    expect((await reg.install(tttZip, true)).status).toBe('active');
    expect(reg.catalog().map((m) => m.id)).toEqual(['tictactoe']);
    expect(fs.existsSync(path.join(reg.pluginDir('tictactoe', '1.0.0'), 'server/rules.js'))).toBe(true);
  });
});
