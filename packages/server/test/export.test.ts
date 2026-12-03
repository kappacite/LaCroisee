import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { pack, runReplay } from '@webgames/sdk/cli';
import { exportRecords, runExport } from '../src/export.js';
import { createRegistry } from '../src/plugins/registry.js';
import { createRoomService } from '../src/rooms/rooms.js';
import { createSqliteStore } from '../src/store/sqlite.js';

const runnerPath = inject('runnerPath');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wg-export-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const place = (cell: number) => ({ name: 'place', payload: { cell } });
let totalActions = 0;

beforeAll(async () => {
  const { zipPath } = await pack(fileURLToPath(new URL('../../sdk/test/fixtures/tictactoe', import.meta.url)), { outDir: root, skipChecks: true });
  const store = createSqliteStore(path.join(root, 'webgames.db'));
  const reg = createRegistry({ dataDir: root, store, runnerPath });
  await reg.install(fs.readFileSync(zipPath));
  const svc = createRoomService({ store, registry: reg });
  for (const [a, b] of [['Alicia', 'Bobby'], ['Carla', 'Dimitri'], ['Elodie', 'Fabrice']] as const) {
    const r = await svc.create('tictactoe', a);
    const j = await svc.join(r.code, b);
    await svc.start(r.token);
    const moves = a === 'Elodie' ? [0] : [0, 3, 1, 4, 2]; // X wins on the top row
    for (const [i, cell] of moves.entries()) {
      await svc.act(i % 2 === 0 ? r.token : j.token, place(cell));
    }
    if (a !== 'Elodie') totalActions += moves.length;
  }
  await reg.dispose();
  store.close();
});

describe('export', () => {
  it('exports only finished games, anonymised', async () => {
    const out = path.join(root, 'out.jsonl');
    expect(await runExport({ dataDir: root, out })).toBe(2);
    const text = fs.readFileSync(out, 'utf8');
    const lines = text.trim().split('\n');
    expect(lines).toHaveLength(2);
    for (const n of ['Alicia', 'Bobby', 'Carla', 'Dimitri', 'Elodie', 'Fabrice']) expect(text).not.toContain(n);
    expect(JSON.parse(lines[0]!)).toMatchObject({ plugin: { id: 'tictactoe' }, players: ['0', '1'], source: 'human' });
  });

  it('filters by plugin', async () => {
    const out = path.join(root, 'none.jsonl');
    expect(await runExport({ dataDir: root, pluginId: 'other', out })).toBe(0);
    expect(fs.readFileSync(out, 'utf8')).toBe('');
  });

  it('every line replays with the SDK', async () => {
    const out = path.join(root, 'replay.jsonl');
    await runExport({ dataDir: root, out });
    const version = (JSON.parse(fs.readFileSync(out, 'utf8').split('\n')[0]!) as { plugin: { version: string } }).plugin.version;
    const steps = path.join(root, 'steps.jsonl');
    await runReplay({ pluginDir: path.join(root, 'plugins', 'tictactoe', version), records: out, out: steps });
    expect(fs.readFileSync(steps, 'utf8').trim().split('\n')).toHaveLength(totalActions);
  });

  it('exportRecords works on a store', () => {
    const store = createSqliteStore(path.join(root, 'webgames.db'));
    expect([...exportRecords(store)]).toHaveLength(2);
    store.close();
  });
});

describe('runExport without a database', () => {
  it('throws and does not create an empty DB', async () => {
    const empty = fs.mkdtempSync(path.join(root, 'empty-'));
    await expect(runExport({ dataDir: empty })).rejects.toThrow(/base introuvable/);
    expect(fs.existsSync(path.join(empty, 'webgames.db'))).toBe(false);
  });
});
