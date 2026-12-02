import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TEMPLATE = fileURLToPath(new URL('../../template/', import.meta.url));
const ID_RE = /^[a-z0-9-]{1,40}$/;

/** Copy template/ to <dir>/<id>, filling __ID__/__NAME__. Returns the created folder. */
export async function createGame(o: { id: string; dir?: string; name?: string }): Promise<string> {
  if (!ID_RE.test(o.id)) throw new Error(`id invalide "${o.id}" : attendu ${ID_RE}`);
  const target = path.resolve(o.dir ?? 'plugins-src', o.id);
  if (fs.existsSync(target)) throw new Error(`${target} existe déjà`);
  const name = o.name ?? o.id;
  fs.cpSync(TEMPLATE, target, { recursive: true });
  for (const f of fs.readdirSync(target, { recursive: true, withFileTypes: true })) {
    if (!f.isFile()) continue;
    const p = path.join(f.parentPath, f.name);
    fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replaceAll('__ID__', o.id).replaceAll('__NAME__', name));
  }
  return target;
}
