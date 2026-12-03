import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { build } from 'esbuild';
import yazl from 'yazl';
import { parseManifest, type Manifest } from '../manifest.js';
import { ALLOWED_EXTENSIONS } from '../plugin-zip.js';

export class PackError extends Error {
  override name = 'PackError';
  constructor(public errors: string[]) {
    super(errors.join('\n'));
  }
}

const FIXED_DATE = new Date(Date.UTC(2020, 0, 1));

/** Run a package's JS bin with the current node: no shell, so paths with spaces are safe. */
function runCheck(pkg: string, bin: string, args: string[], cwd: string): void {
  let entry: string | undefined;
  for (const from of [path.join(cwd, 'noop.js'), import.meta.filename]) {
    try {
      const pj = createRequire(from).resolve(`${pkg}/package.json`);
      const bins = (JSON.parse(fs.readFileSync(pj, 'utf8')) as { bin: Record<string, string> }).bin;
      entry = path.join(path.dirname(pj), bins[bin]!);
      break;
    } catch {
      // not resolvable from here: try the next location
    }
  }
  if (!entry) throw new PackError([`${pkg} introuvable depuis ${cwd}`]);
  const r = spawnSync(process.execPath, [entry, ...args], { cwd, encoding: 'utf8' });
  if (r.status !== 0) {
    throw new PackError([`${bin} ${args.join(' ')} a échoué :\n${r.stdout}${r.stderr}${r.error ?? ''}`]);
  }
}

/** Bundle src/rules.ts into one self-contained ESM file; rejects unbundled imports. */
export async function bundleRules(pluginDir: string, outfile: string): Promise<void> {
  const rules = await build({
    entryPoints: [path.join(pluginDir, 'src/rules.ts')],
    outfile,
    bundle: true, format: 'esm', platform: 'neutral', target: 'es2023', conditions: ['source'],
    mainFields: ['module', 'main'], minify: false, legalComments: 'none', sourcemap: false,
    logLevel: 'silent', metafile: true,
  }).catch((e: { errors?: { text: string }[]; message: string }) => {
    throw new PackError(e.errors?.map((x) => x.text) ?? [e.message]);
  });
  // esbuild's metafile lists every import/require/import() left unbundled
  const external = Object.values(rules.metafile.outputs).flatMap((o) => o.imports.map((i) => i.path));
  if (external.length) {
    throw new PackError([`le bundle des règles contient des imports externes : ${external.join(', ')}`]);
  }
}

export async function pack(
  pluginDir: string,
  opts: { outDir?: string; skipChecks?: boolean } = {},
): Promise<{ zipPath: string; manifest: Manifest }> {
  pluginDir = path.resolve(pluginDir);
  const manifestPath = path.join(pluginDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) throw new PackError([`manifest.json introuvable dans ${pluginDir}`]);
  let json: unknown;
  try {
    json = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (e) {
    throw new PackError([`manifest.json illisible : ${(e as Error).message}`]);
  }
  const parsed = parseManifest(json);
  if (!parsed.ok) throw new PackError(parsed.errors);
  const manifest = parsed.manifest;
  const errors: string[] = [];
  if (manifest.entry.rules !== 'server/rules.js') errors.push('entry.rules doit valoir "server/rules.js"');
  if (manifest.entry.ui !== 'client/index.html') errors.push('entry.ui doit valoir "client/index.html"');
  if (!fs.existsSync(path.join(pluginDir, manifest.thumbnail))) errors.push(`miniature introuvable : ${manifest.thumbnail}`);
  const uiDir = path.join(pluginDir, 'ui');
  const uiEntry = ['main.ts', 'main.tsx'].map((f) => path.join(uiDir, f)).find((f) => fs.existsSync(f));
  if (!uiEntry) errors.push('ui/main.ts ou ui/main.tsx introuvable');
  if (!fs.existsSync(path.join(uiDir, 'index.html'))) errors.push('ui/index.html introuvable');
  if (!fs.existsSync(path.join(pluginDir, 'src/rules.ts'))) errors.push('src/rules.ts introuvable');
  if (errors.length || !uiEntry) throw new PackError(errors);

  if (!opts.skipChecks) {
    runCheck('typescript', 'tsc', ['--noEmit', '-p', pluginDir], pluginDir);
    runCheck('vitest', 'vitest', ['run'], pluginDir);
  }

  const outDir = path.resolve(opts.outDir ?? path.join(pluginDir, 'out'));
  fs.mkdirSync(outDir, { recursive: true });
  const stage = fs.mkdtempSync(path.join(outDir, '.stage-'));
  try {
    await bundleRules(pluginDir, path.join(stage, 'server/rules.js'));
    await build({
      entryPoints: [uiEntry],
      outdir: path.join(stage, 'client'), entryNames: 'main', assetNames: 'assets/[name]-[hash]',
      loader: { '.woff2': 'file', '.svg': 'file', '.png': 'file', '.webp': 'file' },
      bundle: true, format: 'esm', platform: 'browser', target: 'es2023', conditions: ['source'],
      legalComments: 'none', logLevel: 'silent',
    }).catch((e: { errors?: { text: string }[]; message: string }) => {
      throw new PackError(e.errors?.map((x) => x.text) ?? [e.message]);
    });
    fs.copyFileSync(path.join(uiDir, 'index.html'), path.join(stage, 'client/index.html'));
    fs.copyFileSync(manifestPath, path.join(stage, 'manifest.json'));
    fs.mkdirSync(path.dirname(path.join(stage, manifest.thumbnail)), { recursive: true });
    fs.copyFileSync(path.join(pluginDir, manifest.thumbnail), path.join(stage, manifest.thumbnail));

    // every emitted client file (js, css, hashed assets) ships; sorted for a reproducible zip
    const emitted = (dir: string): string[] =>
      fs.readdirSync(path.join(stage, dir), { withFileTypes: true }).flatMap((d) =>
        d.isDirectory() ? emitted(`${dir}/${d.name}`) : [`${dir}/${d.name}`]);
    const client = emitted('client');
    const bad = client.filter((n) => !ALLOWED_EXTENSIONS.some((x) => n.endsWith(x)));
    if (bad.length) throw new PackError(bad.map((n) => `extension interdite : ${n}`));
    const names = [...new Set(['manifest.json', 'server/rules.js', manifest.thumbnail, ...client])].sort();
    const zip = new yazl.ZipFile();
    for (const n of names) zip.addFile(path.join(stage, n), n, { mtime: FIXED_DATE, mode: 0o100644 });
    zip.end();
    const zipPath = path.join(outDir, `${manifest.id}-${manifest.version}.zip`);
    await new Promise<void>((resolve, reject) => {
      const ws = fs.createWriteStream(zipPath);
      ws.on('finish', resolve).on('error', reject);
      zip.outputStream.on('error', reject).pipe(ws);
    });
    return { zipPath, manifest };
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}
