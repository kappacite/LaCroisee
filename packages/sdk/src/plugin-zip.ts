import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import yauzl from 'yauzl';
import { isSafeRelativePath, parseManifest, type Manifest } from './manifest.js';

export const ZIP_LIMITS = { maxZipBytes: 10 * 1024 ** 2, maxTotalBytes: 50 * 1024 ** 2, maxEntries: 200 } as const;
export const ALLOWED_EXTENSIONS = ['.json', '.js', '.html', '.css', '.svg', '.png', '.webp', '.jpg', '.woff2', '.txt'] as const;

export class PluginZipError extends Error {
  constructor(public errors: string[]) {
    super(errors.join('\n'));
    this.name = 'PluginZipError';
  }
}

export interface PluginZip { manifest: Manifest; files: Map<string, Buffer>; sha256: string }

/** Security boundary: validates an untrusted plugin zip fully in memory; nothing touches the disk. */
export async function readPluginZip(zip: Buffer, limits: Partial<Record<keyof typeof ZIP_LIMITS, number>> = {}): Promise<PluginZip> {
  const { maxZipBytes, maxTotalBytes, maxEntries } = { ...ZIP_LIMITS, ...limits };
  if (zip.length > maxZipBytes) throw new PluginZipError([`zip trop gros (maxZipBytes ${maxZipBytes})`]);
  const sha256 = crypto.createHash('sha256').update(zip).digest('hex');
  const overflow = `taille décompressée > maxTotalBytes (${maxTotalBytes})`;

  const files = await new Promise<Map<string, Buffer>>((resolve, reject) => {
    const errors: string[] = [];
    const out = new Map<string, Buffer>();
    const seen = new Set<string>();
    let total = 0;
    let zf: yauzl.ZipFile | undefined;
    const fail = (errs: string[]) => { zf?.close(); reject(new PluginZipError(errs)); };

    yauzl.fromBuffer(zip, { lazyEntries: true, validateEntrySizes: true, strictFileNames: true }, (err, z) => {
      if (err || !z) return reject(new PluginZipError([`zip illisible : ${err?.message ?? 'inconnu'}`]));
      zf = z;
      if (z.entryCount > maxEntries) return fail([`trop d'entrées : ${z.entryCount} (maxEntries ${maxEntries})`]);
      z.on('error', (e: Error) => fail([`zip invalide : ${e.message}`]));
      z.on('end', () => (errors.length ? fail(errors) : resolve(out)));
      z.on('entry', (e: yauzl.Entry) => {
        const name = e.fileName;
        const isDir = name.endsWith('/');
        if (!isSafeRelativePath(isDir ? name.slice(0, -1) : name)) errors.push(`chemin non sûr : ${name}`);
        else if (!isDir) {
          if (((e.externalFileAttributes >>> 16) & 0o170000) === 0o120000) errors.push(`lien symbolique interdit : ${name}`);
          else if (seen.has(name.toLowerCase())) errors.push(`doublon : ${name}`);
          else if (!ALLOWED_EXTENSIONS.some((x) => name.endsWith(x))) errors.push(`extension interdite : ${name}`);
          else {
            seen.add(name.toLowerCase());
            if (e.uncompressedSize > maxTotalBytes - total) return fail([overflow]);
            return z.openReadStream(e, (err2, s) => {
              if (err2 || !s) return fail([`lecture impossible de ${name} : ${err2?.message}`]);
              const chunks: Buffer[] = [];
              s.on('data', (c: Buffer) => {
                total += c.length;
                if (total > maxTotalBytes) { s.destroy(); return fail([overflow]); }
                chunks.push(c);
              });
              s.on('error', (e2: Error) => fail([`lecture impossible de ${name} : ${e2.message}`]));
              s.on('end', () => { out.set(name, Buffer.concat(chunks)); z.readEntry(); });
            });
          }
        }
        z.readEntry();
      });
      z.readEntry();
    });
  });

  const raw = files.get('manifest.json');
  if (!raw) throw new PluginZipError(['manifest.json absent']);
  let json: unknown;
  try { json = JSON.parse(raw.toString('utf8')); } catch { throw new PluginZipError(['manifest.json : JSON invalide']); }
  const parsed = parseManifest(json);
  if (!parsed.ok) throw new PluginZipError(parsed.errors.map((m) => `manifest.json : ${m}`));
  const { manifest } = parsed;
  const errors: string[] = [];
  for (const [what, p] of [['entry.rules', manifest.entry.rules], ['entry.ui', manifest.entry.ui], ['thumbnail', manifest.thumbnail]] as const) {
    if (!files.has(p)) errors.push(`${what} absent du zip : ${p}`);
  }
  if (errors.length) throw new PluginZipError(errors);
  return { manifest, files, sha256 };
}

export function writePluginFiles(files: Map<string, Buffer>, destDir: string): void {
  const root = path.resolve(destDir);
  for (const [p, buf] of files) {
    const target = path.resolve(root, p);
    if (!isSafeRelativePath(p) || !target.startsWith(root + path.sep)) throw new Error(`chemin non sûr : ${p}`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, buf);
  }
}
