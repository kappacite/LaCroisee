#!/usr/bin/env node
import path from 'node:path';
import { parseArgs } from 'node:util';
import { ConfigError, loadConfig } from './config.js';
import { runExport } from './export.js';
import { startServer } from './main.js';

async function start(): Promise<void> {
  const server = await startServer(loadConfig(process.env));
  let stopping = false;
  const stop = () => {
    if (stopping) process.exit(1);
    stopping = true;
    server.close().then(() => process.exit(0), () => process.exit(1));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

async function exportCmd(): Promise<void> {
  const { values } = parseArgs({ args: process.argv.slice(3), options: { plugin: { type: 'string' }, out: { type: 'string' } }, strict: true });
  const dataDir = path.resolve(process.env['DATA_DIR'] ?? './data');
  const n = await runExport({ dataDir, pluginId: values.plugin, out: values.out });
  process.stderr.write(`${n} partie(s) exportée(s)
`);
}

// adding a subcommand = one entry here
const commands: Record<string, () => Promise<void>> = { start, export: exportCmd };

const name = process.argv[2] ?? 'start';
const run = commands[name];
if (!run) {
  process.stderr.write(`usage: webgames-server [${Object.keys(commands).join('|')}]\n`);
  process.exit(2);
}
run().catch((e: unknown) => {
  process.stderr.write(`${e instanceof ConfigError ? e.message : e instanceof Error ? e.stack ?? e.message : String(e)}\n`);
  process.exit(1);
});
