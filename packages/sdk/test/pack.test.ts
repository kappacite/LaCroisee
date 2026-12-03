import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import yauzl from 'yauzl';
import { pack, PackError } from '../src/cli/pack.js';
import { readPluginZip } from '../src/plugin-zip.js';

const fixture = fileURLToPath(new URL('./fixtures/tictactoe', import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wg-pack-'));
// inside packages/sdk (gitignored) so `@webgames/sdk` self-resolves from copies of the fixture
const repoTmp = fileURLToPath(new URL('../.tmp-test-pack/', import.meta.url));
afterAll(() => fs.rmSync(repoTmp, { recursive: true, force: true }));

function readZip(file: string): Promise<Map<string, Buffer>> {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true }, (err, zip) => {
      if (err) return reject(err);
      const out = new Map<string, Buffer>();
      zip.on('error', reject);
      zip.on('end', () => resolve(out));
      zip.on('entry', (e: yauzl.Entry) => {
        zip.openReadStream(e, (err2, s) => {
          if (err2) return reject(err2);
          const chunks: Buffer[] = [];
          s.on('data', (c: Buffer) => chunks.push(c));
          s.on('end', () => { out.set(e.fileName, Buffer.concat(chunks)); zip.readEntry(); });
        });
      });
      zip.readEntry();
    });
  });
}

describe('pack', () => {
  it('builds the plugin zip', async () => {
    const outDir = tmp();
    const { zipPath, manifest } = await pack(fixture, { outDir, skipChecks: true });
    expect(path.basename(zipPath)).toBe('tictactoe-1.0.0.zip');
    expect(manifest.id).toBe('tictactoe');
    const files = await readZip(zipPath);
    const names = [...files.keys()];
    expect(names).toEqual([...names].sort());
    for (const n of ['client/index.html', 'client/main.js', 'client/main.css', 'manifest.json', 'server/rules.js', 'thumbnail.svg']) {
      expect(names).toContain(n);
    }
    expect(names.some((n) => /^client\/assets\/.+\.woff2$/.test(n))).toBe(true);
    expect(files.get('client/index.html')!.toString()).toContain('main.css');
    expect(files.get('client/main.css')!.toString()).toContain('--wg-accent');
    await readPluginZip(fs.readFileSync(zipPath));
    const rules = files.get('server/rules.js')!.toString();
    expect(rules).not.toMatch(/^\s*import\s/m);
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'rules.mjs'), rules);
    const mod = await import(pathToFileURL(path.join(dir, 'rules.mjs')).href);
    expect(typeof mod.default.setup).toBe('function');
    expect(mod.default.actions).toBeDefined();
  });

  it('is reproducible', async () => {
    const a = await pack(fixture, { outDir: tmp(), skipChecks: true });
    const b = await pack(fixture, { outDir: tmp(), skipChecks: true });
    expect(fs.readFileSync(a.zipPath).equals(fs.readFileSync(b.zipPath))).toBe(true);
  });

  it('rejects an invalid manifest', async () => {
    const dir = tmp();
    fs.cpSync(fixture, dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ id: 'Bad Id' }));
    const err = await pack(dir, { outDir: tmp(), skipChecks: true }).catch((e) => e);
    expect(err).toBeInstanceOf(PackError);
    expect(err.errors.length).toBeGreaterThan(0);
  });

  it('copies a nested thumbnail', async () => {
    fs.mkdirSync(repoTmp, { recursive: true });
    const dir = fs.mkdtempSync(repoTmp);
    fs.cpSync(fixture, dir, { recursive: true });
    fs.mkdirSync(path.join(dir, 'img'));
    fs.renameSync(path.join(dir, 'thumbnail.svg'), path.join(dir, 'img/t.svg'));
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ ...manifest, thumbnail: 'img/t.svg' }));
    const { zipPath } = await pack(dir, { outDir: tmp(), skipChecks: true });
    expect((await readZip(zipPath)).has('img/t.svg')).toBe(true);
  });

  it('packs the fixture with typecheck and tests enabled', async () => {
    const { zipPath } = await pack(fixture, { outDir: tmp() });
    expect(fs.existsSync(zipPath)).toBe(true);
  }, 180_000);
});
