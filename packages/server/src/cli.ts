#!/usr/bin/env node
import { ConfigError, loadConfig } from './config.js';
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

// adding a subcommand = one entry here
const commands: Record<string, () => Promise<void>> = { start };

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
