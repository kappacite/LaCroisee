import fs from 'node:fs';
import path from 'node:path';
import type { GameRecord } from '@webgames/sdk/simulate';
import { createSqliteStore } from './store/sqlite.js';
import type { RoomStore } from './store/types.js';

/** One anonymised, replayable record per finished game (seats only: no nickname, no token). */
export function* exportRecords(store: RoomStore, pluginId?: string): Generator<GameRecord> {
  let skipped = 0;
  for (const room of store.listFinished(pluginId)) {
    if (!room.match || !room.result) {
      skipped++;
      continue;
    }
    yield {
      plugin: { id: room.pluginId, version: room.pluginVersion },
      seed: room.seed,
      players: room.match.players,
      actions: store.getActions(room.code).map((a) => ({ player: a.player, name: a.name, payload: a.payload })),
      result: room.result,
      source: room.source,
    };
  }
  if (skipped) process.stderr.write(`export: ${skipped} partie(s) ignorée(s) (état incomplet)\n`);
}

export async function runExport(opts: { dataDir: string; pluginId?: string; out?: string | NodeJS.WritableStream }): Promise<number> {
  // ponytail: opens read-write (createSqliteStore has no read-only mode); fine for a one-shot export
  const dbPath = path.join(opts.dataDir, 'webgames.db');
  if (!fs.existsSync(dbPath)) throw new Error(`export: base introuvable (${dbPath})`);
  const store = createSqliteStore(dbPath);
  try {
    const lines = [...exportRecords(store, opts.pluginId)].map((r) => `${JSON.stringify(r)}\n`);
    const text = lines.join('');
    if (typeof opts.out === 'string') fs.writeFileSync(opts.out, text);
    else (opts.out ?? process.stdout).write(text);
    return lines.length;
  } finally {
    store.close();
  }
}
