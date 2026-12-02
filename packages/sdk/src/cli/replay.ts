import fs from 'node:fs';
import type { Writable } from 'node:stream';
import { replaySteps, type GameRecord } from '../simulate.js';
import { withOutput } from './io.js';
import { loadPlugin } from './load-plugin.js';

export async function runReplay(o: {
  pluginDir: string;
  records: string;
  out?: string | Writable;
  /** Replay records even if their plugin id/version differ from the loaded manifest. */
  force?: boolean;
}): Promise<void> {
  const { def, manifest } = await loadPlugin(o.pluginDir);
  const lines = fs.readFileSync(o.records, 'utf8').split(/\r?\n/);
  const records = lines.flatMap((text, i) => {
    if (!text.trim()) return [];
    let record: GameRecord;
    try {
      record = JSON.parse(text) as GameRecord;
    } catch (e) {
      throw new Error(`${o.records} ligne ${i + 1} : JSON invalide (${(e as Error).message})`);
    }
    const p = record.plugin;
    if (!o.force && (p?.id !== manifest.id || p?.version !== manifest.version)) {
      throw new Error(
        `${o.records} ligne ${i + 1} : enregistrement pour ${p?.id}@${p?.version}, plugin chargé ${manifest.id}@${manifest.version} (--force pour rejouer quand même)`,
      );
    }
    return [record];
  });
  await withOutput(o.out, (line) => {
    for (const r of records) for (const step of replaySteps(def, r)) line(step);
  });
}
