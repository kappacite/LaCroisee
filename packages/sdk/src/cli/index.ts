#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { createGame } from './create-game.js';
import { pack, PackError } from './pack.js';
import { runReplay } from './replay.js';
import { runSimulate } from './simulate.js';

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
  async simulate(args) {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { games: { type: 'string' }, players: { type: 'string' }, seed: { type: 'string' }, out: { type: 'string' } },
    });
    await runSimulate({
      pluginDir: positionals[0] ?? '.',
      games: Number(values.games),
      players: Number(values.players),
      seed: values.seed,
      out: values.out,
    });
  },
  async replay(args) {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { out: { type: 'string' }, force: { type: 'boolean' } },
    });
    const [pluginDir, records] = positionals;
    if (!pluginDir || !records) throw new Error('usage: webgames replay <pluginDir> <records.jsonl> [--out file] [--force]');
    await runReplay({ pluginDir, records, out: values.out, force: values.force });
  },
  async 'create-game'(args) {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { dir: { type: 'string' }, name: { type: 'string' } },
    });
    if (!positionals[0]) throw new Error('usage: webgames create-game <id> [--dir plugins-src] [--name Nom]');
    console.log(await createGame({ id: positionals[0], dir: values.dir, name: values.name }));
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
