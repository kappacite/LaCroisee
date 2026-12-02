// Bundles the sandbox runner (engine inlined, zero imports) and copies the import-blocking hook beside it.
import { copyFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const outFile = process.argv[2];
if (!outFile) throw new Error('usage: build-runner.mjs <outFile>');
const src = fileURLToPath(new URL('../src/sandbox/', import.meta.url));
const result = await build({
  entryPoints: [join(src, 'runner.ts')],
  outfile: resolve(outFile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  conditions: ['source'],
  metafile: true,
  logLevel: 'warning',
});
// the import hook only lets the runner and the rules file resolve: any import left in the bundle would fail at start
const imports = Object.values(result.metafile.outputs).flatMap((o) => o.imports);
if (imports.length) throw new Error(`runner bundle must have no imports: ${imports.map((i) => i.path).join(', ')}`);
copyFileSync(join(src, 'block-imports.mjs'), join(dirname(resolve(outFile)), 'block-imports.mjs'));
