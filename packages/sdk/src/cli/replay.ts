import fs from 'node:fs';
import type { Writable } from 'node:stream';
import { replaySteps, type GameRecord } from '../simulate.js';
import { withOutput } from './io.js';
import { loadPlugin } from './load-plugin.js';

export async function runReplay(o: { pluginDir: string; records: string; out?: string | Writable }): Promise<void> {
  const { def } = await loadPlugin(o.pluginDir);
  const lines = fs.readFileSync(o.records, 'utf8').split(/\r?\n/);
  const records = lines.flatMap((text, i) => {
    if (!text.trim()) return [];
    try {
      return [JSON.parse(text) as GameRecord];
    } catch (e) {
      throw new Error(`${o.records} ligne ${i + 1} : JSON invalide (${(e as Error).message})`);
    }
  });
  await withOutput(o.out, (line) => {
    for (const r of records) for (const step of replaySteps(def, r)) line(step);
  });
}
