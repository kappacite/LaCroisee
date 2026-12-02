import path from 'node:path';
import semver from 'semver';
import type { Manifest } from '@webgames/sdk/manifest';
import { createSandbox, type RulesSandbox } from '../sandbox/sandbox.js';
import type { PluginRecord, PluginStatus, RoomStore } from '../store/types.js';
import { installPlugin } from './installer.js';

export interface PluginRegistry {
  install(zip: Buffer): Promise<PluginRecord>;
  list(): PluginRecord[];
  catalog(): Manifest[];
  latest(id: string): PluginRecord | undefined;
  get(id: string, version: string): PluginRecord | undefined;
  pluginDir(id: string, version: string): string;
  sandbox(id: string, version: string): RulesSandbox;
  setStatus(id: string, version: string, status: PluginStatus): void;
  dispose(): Promise<void>;
}

export function createRegistry(opts: { dataDir: string; store: RoomStore; runnerPath: string }): PluginRegistry {
  const { store } = opts;
  const sandboxes = new Map<string, RulesSandbox>();
  // ponytail: one install at a time (admin-only endpoint); per-id queues if installs ever need to overlap
  let chain: Promise<unknown> = Promise.resolve();
  const pluginDir = (id: string, version: string) => path.join(opts.dataDir, 'plugins', id, version);

  const latest = (id: string) =>
    store
      .listPlugins()
      .filter((p) => p.id === id && p.status === 'active')
      .sort((a, b) => semver.rcompare(a.version, b.version))[0];

  return {
    install(zip) {
      const run = chain.then(() => installPlugin(opts, zip));
      chain = run.catch(() => undefined);
      return run;
    },
    list: () => store.listPlugins(),
    catalog() {
      const ids = new Set(store.listPlugins().map((p) => p.id));
      return [...ids]
        .map((id) => latest(id)?.manifest)
        .filter((m): m is Manifest => m !== undefined)
        .sort((a, b) => a.name.localeCompare(b.name));
    },
    latest,
    get: (id, version) => store.getPlugin(id, version),
    pluginDir,
    sandbox(id, version) {
      const rec = store.getPlugin(id, version);
      if (!rec) throw new Error(`plugin ${id}@${version} non installé`);
      const key = JSON.stringify([id, version]);
      let sb = sandboxes.get(key);
      if (!sb) {
        sb = createSandbox({ rulesPath: path.join(pluginDir(id, version), rec.manifest.entry.rules), runnerPath: opts.runnerPath });
        sandboxes.set(key, sb);
      }
      return sb;
    },
    setStatus: (id, version, status) => store.setPluginStatus(id, version, status),
    async dispose() {
      const all = [...sandboxes.values()];
      sandboxes.clear();
      await Promise.all(all.map((s) => s.dispose()));
    },
  };
}
