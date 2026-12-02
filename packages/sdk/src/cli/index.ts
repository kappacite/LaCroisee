#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { pack, PackError } from './pack.js';

const commands: Record<string, (args: string[]) => Promise<void>> = {
  async pack(args) {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { out: { type: 'string' }, 'skip-checks': { type: 'boolean' } },
    });
    const { zipPath } = await pack(positionals[0] ?? '.', { outDir: values.out, skipChecks: values['skip-checks'] });
    console.log(zipPath);
  },
};

const [cmd, ...rest] = process.argv.slice(2);
const run = cmd && commands[cmd];
if (!run) {
  console.error(`Usage: webgames <${Object.keys(commands).join('|')}> [options]`);
  process.exit(1);
}
run(rest).catch((e: unknown) => {
  if (e instanceof PackError) for (const m of e.errors) console.error(m);
  else console.error(e);
  process.exit(1);
});
