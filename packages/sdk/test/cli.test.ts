import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Writable } from 'node:stream';
import { createGame } from '../src/cli/create-game.js';
import { parseManifest } from '../src/manifest.js';
import { pack } from '../src/cli/pack.js';
import { runReplay } from '../src/cli/replay.js';
import { runSimulate } from '../src/cli/simulate.js';

const fixture = fileURLToPath(new URL('./fixtures/tictactoe', import.meta.url));
const sdkDir = fileURLToPath(new URL('..', import.meta.url));
// Scaffolded inside the package (gitignored, removed after) so the junction below resolves esbuild/zod/engine too.
const repoTmp = fileURLToPath(new URL('../.tmp-test/', import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wg-cli-'));
afterAll(() => fs.rmSync(repoTmp, { recursive: true, force: true }));

function sink(): { w: Writable; text: () => string } {
  const chunks: string[] = [];
  return {
    w: new Writable({ write(c, _e, cb) { chunks.push(String(c)); cb(); } }),
    text: () => chunks.join(''),
  };
}

// Construit le plugin d'exemple avec esbuild : plus de 5 s quand toute la suite tourne en parallèle.
describe('simulate / replay', { timeout: 30_000 }, () => {
  it('simulates 20 games then replays them', async () => {
    const s = sink();
    await runSimulate({ pluginDir: fixture, games: 20, players: 2, out: s.w });
    const lines = s.text().trim().split('\n');
    expect(lines).toHaveLength(20);
    const records = lines.map((l) => JSON.parse(l) as { source: string; actions: unknown[] });
    expect(records.every((r) => r.source === 'simulated')).toBe(true);

    const file = path.join(tmp(), 'r.jsonl');
    fs.writeFileSync(file, lines.join('\n') + '\n\n');
    const out = path.join(tmp(), 'steps.jsonl');
    await runReplay({ pluginDir: fixture, records: file, out });
    const steps = fs.readFileSync(out, 'utf8').trim().split('\n');
    expect(steps).toHaveLength(records.reduce((n, r) => n + r.actions.length, 0));
  });

  it('validates players, games and malformed lines', async () => {
    await expect(runSimulate({ pluginDir: fixture, games: 1, players: 3, out: sink().w })).rejects.toThrow(/players/);
    await expect(runSimulate({ pluginDir: fixture, games: 0, players: 2, out: sink().w })).rejects.toThrow(/games/);
    const file = path.join(tmp(), 'bad.jsonl');
    fs.writeFileSync(file, '\nnot json\n');
    await expect(runReplay({ pluginDir: fixture, records: file, out: sink().w })).rejects.toThrow(/ligne 2/);
  });

  it('replay rejects records from another plugin id/version unless forced', async () => {
    const s = sink();
    await runSimulate({ pluginDir: fixture, games: 1, players: 2, out: s.w });
    const rec = JSON.parse(s.text().trim()) as { plugin: { id: string; version: string } };
    const file = path.join(tmp(), 'v.jsonl');
    const write = (plugin: object) => fs.writeFileSync(file, `\n${JSON.stringify({ ...rec, plugin })}\n`);

    write({ ...rec.plugin, version: '9.9.9' });
    await expect(runReplay({ pluginDir: fixture, records: file, out: sink().w })).rejects.toThrow(/ligne 2.*9\.9\.9/);
    const forced = sink();
    await runReplay({ pluginDir: fixture, records: file, out: forced.w, force: true });
    expect(forced.text().trim()).not.toBe('');

    write({ ...rec.plugin, id: 'autre-jeu' });
    await expect(runReplay({ pluginDir: fixture, records: file, out: sink().w })).rejects.toThrow(/ligne 2.*autre-jeu/);
  });
});

describe('create-game', () => {
  it('scaffolds a packable, simulable plugin', async () => {
    const dir = path.join(repoTmp, 'a');
    const folder = await createGame({ id: 'mon-jeu', dir });
    expect(JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8')).id).toBe('mon-jeu');
    expect(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')).toContain('@webgames-plugin/mon-jeu');
    // what `pnpm install` does for a real plugin: make `@webgames/sdk` resolvable from the plugin folder
    fs.mkdirSync(path.join(folder, 'node_modules/@webgames'), { recursive: true });
    fs.symlinkSync(sdkDir, path.join(folder, 'node_modules/@webgames/sdk'), 'junction');
    const { zipPath } = await pack(folder, { outDir: tmp(), skipChecks: true });
    expect(fs.existsSync(zipPath)).toBe(true);
    const s = sink();
    await runSimulate({ pluginDir: folder, games: 2, players: 2, out: s.w });
    expect(s.text().trim().split('\n')).toHaveLength(2);
    await expect(createGame({ id: 'mon-jeu', dir })).rejects.toThrow(/existe/);
  });

  it('a game created from the template passes its own simulation', async () => {
    const folder = await createGame({ id: 'sim-jeu', dir: path.join(repoTmp, 'sim') });
    fs.mkdirSync(path.join(folder, 'node_modules/@webgames'), { recursive: true });
    fs.symlinkSync(sdkDir, path.join(folder, 'node_modules/@webgames/sdk'), 'junction');
    const s = sink();
    await runSimulate({ pluginDir: folder, games: 50, players: 2, out: s.w });
    expect(s.text().trim().split('\n')).toHaveLength(50);
  });

  it('rejects invalid ids without touching disk', async () => {
    const dir = path.join(tmp(), 'plugins');
    await expect(createGame({ id: 'Mon Jeu', dir })).rejects.toThrow(/invalide/);
    expect(fs.existsSync(dir)).toBe(false);
  });

  it('escapes the name in every generated file', async () => {
    const name = `Jeu de l'oie "<&>"`;
    const folder = await createGame({ id: 'oie', dir: tmp(), name });
    const parsed = parseManifest(JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8')));
    expect(parsed.ok && parsed.manifest.name).toBe(name);
    const main = fs.readFileSync(path.join(folder, 'ui/main.ts'), 'utf8');
    expect(main).toContain(`textContent = ${JSON.stringify(name)};`);
    const html = fs.readFileSync(path.join(folder, 'ui/index.html'), 'utf8');
    expect(html).toContain('<title>Jeu de l&#39;oie &quot;&lt;&amp;&gt;&quot;</title>');
  });

  it('keeps $ patterns and placeholder-like text in the name literal', async () => {
    const name = "Cash $' $& $$ __NAME__\\";
    const folder = await createGame({ id: 'cash', dir: tmp(), name });
    const parsed = parseManifest(JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8')));
    expect(parsed.ok && parsed.manifest.name).toBe(name);
    const main = fs.readFileSync(path.join(folder, 'ui/main.ts'), 'utf8');
    expect(main).toContain(`textContent = ${JSON.stringify(name)};`);
  });

  it('rejects invalid names without touching disk', async () => {
    const dir = path.join(tmp(), 'plugins');
    await expect(createGame({ id: 'ok', dir, name: '' })).rejects.toThrow(/nom invalide/);
    await expect(createGame({ id: 'ok', dir, name: 'x'.repeat(61) })).rejects.toThrow(/nom invalide/);
    expect(fs.existsSync(dir)).toBe(false);
  });
});
