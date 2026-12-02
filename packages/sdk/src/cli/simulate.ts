import type { Writable } from 'node:stream';
import { simulate } from '../simulate.js';
import { withOutput } from './io.js';
import { loadPlugin } from './load-plugin.js';

export async function runSimulate(o: {
  pluginDir: string;
  games: number;
  players: number;
  seed?: string;
  out?: string | Writable;
}): Promise<void> {
  const { def, manifest } = await loadPlugin(o.pluginDir);
  if (!Number.isInteger(o.games) || o.games < 1) throw new Error('--games doit être un entier positif');
  const { min, max } = manifest.players;
  if (!Number.isInteger(o.players) || o.players < min || o.players > max) {
    throw new Error(`--players doit être un entier entre ${min} et ${max}`);
  }
  await withOutput(o.out, (line) => {
    for (const r of simulate(def, {
      plugin: { id: manifest.id, version: manifest.version },
      games: o.games,
      players: o.players,
      seed: o.seed ?? 'sim',
    })) line(r);
  });
}
