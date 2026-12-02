import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { GameDefinition } from '@webgames/engine';
import { parseManifest, type Manifest } from '../manifest.js';
import { readPluginZip, writePluginFiles } from '../plugin-zip.js';
import { bundleRules } from './pack.js';

/** Load rules from a plugin source dir (src/rules.ts) or a packed dir (server/rules.js). */
export async function loadPlugin(dir: string): Promise<{ def: GameDefinition<unknown, unknown>; manifest: Manifest }> {
  dir = path.resolve(dir);
  if (dir.endsWith('.zip')) {
    const { files } = await readPluginZip(fs.readFileSync(dir));
    const unz = fs.mkdtempSync(path.join(os.tmpdir(), 'wg-zip-'));
    try {
      writePluginFiles(files, unz);
      return await loadPlugin(unz);
    } finally {
      fs.rmSync(unz, { recursive: true, force: true });
    }
  }
  const manifestPath = path.join(dir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) throw new Error(`manifest.json introuvable dans ${dir}`);
  const parsed = parseManifest(JSON.parse(fs.readFileSync(manifestPath, 'utf8')));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));

  const packed = path.join(dir, 'server/rules.js');
  let tmp: string | undefined;
  try {
    let file = packed;
    if (!fs.existsSync(packed)) {
      if (!fs.existsSync(path.join(dir, 'src/rules.ts'))) throw new Error(`ni src/rules.ts ni server/rules.js dans ${dir}`);
      tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wg-load-'));
      file = path.join(tmp, 'rules.mjs');
      await bundleRules(dir, file);
    }
    const mod = (await import(pathToFileURL(file).href)) as { default?: GameDefinition<unknown, unknown> };
    if (!mod.default) throw new Error(`${file} n'exporte pas de définition de jeu par défaut`);
    return { def: mod.default, manifest: parsed.manifest };
  } finally {
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  }
}
