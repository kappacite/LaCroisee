import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { manifestSchema } from '../manifest.js';

const TEMPLATE = fileURLToPath(new URL('../../template/', import.meta.url));
const ID_RE = /^[a-z0-9-]{1,40}$/;
const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Copy template/ to <dir>/<id>, filling __ID__/__NAME__. Returns the created folder. */
export async function createGame(o: { id: string; dir?: string; name?: string }): Promise<string> {
  if (!ID_RE.test(o.id)) throw new Error(`id invalide "${o.id}" : attendu ${ID_RE}`);
  const name = o.name ?? o.id;
  const nameCheck = manifestSchema.shape.name.safeParse(name);
  if (!nameCheck.success) throw new Error(`nom invalide "${name}" : 1 à 60 caractères`);
  const target = path.resolve(o.dir ?? 'plugins-src', o.id);
  if (fs.existsSync(target)) throw new Error(`${target} existe déjà`);
  fs.cpSync(TEMPLATE, target, { recursive: true });
  for (const f of fs.readdirSync(target, { recursive: true, withFileTypes: true })) {
    if (!f.isFile()) continue;
    const p = path.join(f.parentPath, f.name);
    // Single pass with a function replacer: `$` in the name is never a replacement pattern
    // and inserted text is never rescanned. "__NAME__" (JSON, TS) becomes a string literal;
    // the bare token only appears in HTML.
    const text = fs.readFileSync(p, 'utf8').replace(/"__NAME__"|__NAME__|__ID__/g, (token) =>
      token === '__ID__' ? o.id
        : token === '"__NAME__"' ? JSON.stringify(name)
        : name.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]!));
    fs.writeFileSync(p, text);
  }
  return target;
}
