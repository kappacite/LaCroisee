import { afterAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import yazl from 'yazl';
import { pack } from '../src/cli/pack.js';
import { runSimulate } from '../src/cli/simulate.js';
import { PluginZipError, readPluginZip, writePluginFiles } from '../src/plugin-zip.js';

const fixture = fileURLToPath(new URL('./fixtures/tictactoe', import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wg-pzip-'));
const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

const manifest = {
  id: 'demo', name: 'Demo', version: '1.0.0', engineApi: '^1.0.0', players: { min: 2, max: 2 },
  durationMinutes: 5, description: 'd', tags: [], entry: { rules: 'server/rules.js', ui: 'client/index.html' }, thumbnail: 'thumb.svg',
};
type Entry = [string, Buffer | string, number?];
const base = (): Entry[] => [
  ['manifest.json', JSON.stringify(manifest)], ['server/rules.js', 'x'], ['client/index.html', 'x'], ['thumb.svg', '<svg/>'],
];
function build(entries: Entry[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const z = new yazl.ZipFile();
    for (const [n, c, mode] of entries) z.addBuffer(Buffer.from(c), n, { ...(mode ? { mode } : {}), forceZip64Format: false });
    const chunks: Buffer[] = [];
    z.outputStream.on('data', (c: Buffer) => chunks.push(c)).on('end', () => resolve(Buffer.concat(chunks))).on('error', reject);
    z.end();
  });
}
const errorsOf = async (p: Promise<unknown>): Promise<string> => {
  try { await p; } catch (e) { expect(e).toBeInstanceOf(PluginZipError); return (e as PluginZipError).errors.join('\n'); }
  throw new Error('expected rejection');
};

async function packed(): Promise<{ zipPath: string; buf: Buffer }> {
  const outDir = tmp(); dirs.push(outDir);
  const { zipPath } = await pack(fixture, { outDir, skipChecks: true });
  return { zipPath, buf: fs.readFileSync(zipPath) };
}

describe('readPluginZip', () => {
  it('accepts the packed tictactoe zip', async () => {
    const { buf } = await packed();
    const r = await readPluginZip(buf);
    expect(r.files.size).toBeGreaterThan(5);
    expect([...r.files.keys()]).toContain("client/main.css");
    expect(r.manifest.id).toBe('tictactoe');
    expect(r.sha256).toBe(crypto.createHash('sha256').update(buf).digest('hex'));
  });

  it.each([
    ['../evil.js', 'xx/evil.js'], ['/abs.js', 'Xabs.js'], ['a\\b.js', 'aXb.js'],
  ])('rejects unsafe path %s', async (name, placeholder) => {
    // yazl refuses unsafe names: build with a same-length placeholder, then patch the raw bytes (local header + central directory)
    const buf = await build([...base(), [placeholder, 'x']]);
    const ph = Buffer.from(placeholder);
    for (let i = buf.indexOf(ph); i >= 0; i = buf.indexOf(ph, i + 1)) Buffer.from(name).copy(buf, i);
    expect(await errorsOf(readPluginZip(buf))).toContain(name);
  });

  it('rejects symlinks', async () => {
    expect(await errorsOf(readPluginZip(await build([...base(), ['link.txt', 'x', 0o120777]])))).toMatch(/lien symbolique.*link.txt/);
  });

  it('rejects duplicates', async () => {
    expect(await errorsOf(readPluginZip(await build([...base(), ['manifest.json', '{}']])))).toMatch(/doublon.*manifest.json/);
  });

  it.each(['MANIFEST.json', 'Server/rules.js'])('rejects case-insensitive duplicate %s', async (name) => {
    expect(await errorsOf(readPluginZip(await build([...base(), [name, 'x']])))).toMatch(/doublon/);
  });

  it('rejects disallowed extension and collects all errors', async () => {
    const m = await errorsOf(readPluginZip(await build([...base(), ['x.exe', 'x'], ['y.sh', 'x']])));
    expect(m).toContain('x.exe');
    expect(m).toContain('y.sh');
  });

  it('rejects missing manifest', async () => {
    expect(await errorsOf(readPluginZip(await build(base().slice(1))))).toContain('manifest.json');
  });

  it('rejects invalid manifest', async () => {
    const e: Entry[] = [['manifest.json', JSON.stringify({ ...manifest, id: 'BAD!' })], ...base().slice(1)];
    expect(await errorsOf(readPluginZip(await build(e)))).toContain('id');
  });

  it('rejects when entry.rules is absent from the zip', async () => {
    expect(await errorsOf(readPluginZip(await build(base().filter(([n]) => n !== 'server/rules.js'))))).toContain('server/rules.js');
  });

  it('rejects a zip bomb quickly', async () => {
    const buf = await build([...base(), ['big.txt', Buffer.alloc(60 * 1024 ** 2)]]);
    expect(buf.length).toBeLessThan(1024 ** 2);
    const t = Date.now();
    expect(await errorsOf(readPluginZip(buf))).toContain('maxTotalBytes');
    expect(Date.now() - t).toBeLessThan(2000);
  });

  it('rejects too many entries and too large zips', async () => {
    const buf = await build([...base(), ['a.txt', 'x']]);
    expect(await errorsOf(readPluginZip(buf, { maxEntries: 3 }))).toContain('maxEntries');
    expect(await errorsOf(readPluginZip(buf, { maxZipBytes: 10 }))).toContain('maxZipBytes');
  });
});

describe('writePluginFiles', () => {
  it('refuses unsafe paths and creates subfolders', () => {
    const d = tmp(); dirs.push(d);
    expect(() => writePluginFiles(new Map([['../x', Buffer.from('x')]]), d)).toThrow(/\.\.\/x/);
    writePluginFiles(new Map([['client/assets/a.png', Buffer.from('x')]]), d);
    expect(fs.existsSync(path.join(d, 'client/assets/a.png'))).toBe(true);
  });
});

describe('loadPlugin on a zip', () => {
  it('simulate works on the packed zip', async () => {
    const { zipPath } = await packed();
    let out = '';
    await runSimulate({ pluginDir: zipPath, games: 2, players: 2, seed: 'a', out: new Writable({ write(c, _e, cb) { out += String(c); cb(); } }) });
    const lines = out.trim().split('\n');
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) JSON.parse(l);
  });
});
