import fs from 'node:fs';
import path from 'node:path';
import semver from 'semver';
import { isEngineCompatible } from '@webgames/sdk/manifest';
import { PluginZipError, readPluginZip, writePluginFiles } from '@webgames/sdk/plugin-zip';
import { createSandbox, SandboxError } from '../sandbox/sandbox.js';
import type { PluginRecord, RoomStore } from '../store/types.js';

export class InstallError extends Error {
  constructor(
    public code: 'INVALID_ZIP' | 'INCOMPATIBLE_ENGINE' | 'ALREADY_INSTALLED' | 'RULES_FAILED',
    public errors: string[],
  ) {
    super(`${code}: ${errors.join('; ')}`);
    this.name = 'InstallError';
  }
}

/**
 * Validates, test-loads in the sandbox, archives under <dataDir>/plugins/<id>/<version>, records it.
 * A version removed by the admin stays removed (bundled games don't come back), unless `revive` (admin upload).
 */
export async function installPlugin(
  opts: { dataDir: string; store: RoomStore; runnerPath: string },
  zip: Buffer,
  revive = false,
): Promise<PluginRecord> {
  const { manifest, files, sha256 } = await readPluginZip(zip).catch((e: unknown) => {
    throw e instanceof PluginZipError ? new InstallError('INVALID_ZIP', e.errors) : e;
  });
  const range = manifest.engineApi.trim();
  if (semver.validRange(range) === '*') throw new InstallError('INCOMPATIBLE_ENGINE', ['une plage explicite est requise']);
  if (!isEngineCompatible(range)) throw new InstallError('INCOMPATIBLE_ENGINE', [`engineApi ${range} incompatible avec ce moteur`]);

  const existing = opts.store.getPlugin(manifest.id, manifest.version);
  const reviving = existing?.status === 'removed' && revive;
  if (existing && !reviving) {
    if (existing.sha256 === sha256) return existing;
    throw new InstallError('ALREADY_INSTALLED', [`${manifest.id}@${manifest.version} existe déjà avec un contenu différent`]);
  }
  if (reviving && existing.sha256 !== sha256) {
    throw new InstallError('ALREADY_INSTALLED', [`${manifest.id}@${manifest.version} a été supprimé : change le numéro de version pour installer un autre contenu`]);
  }

  const pluginsDir = path.join(opts.dataDir, 'plugins');
  fs.mkdirSync(pluginsDir, { recursive: true });
  const staging = fs.mkdtempSync(path.join(pluginsDir, '.staging-'));
  const idDir = path.join(pluginsDir, manifest.id);
  const finalDir = path.join(idDir, manifest.version);
  try {
    try {
      writePluginFiles(files, staging);
    } catch (e) {
      throw new InstallError('INVALID_ZIP', [(e as Error).message]);
    }
    const sandbox = createSandbox({ rulesPath: path.join(staging, manifest.entry.rules), runnerPath: opts.runnerPath });
    try {
      const match = await sandbox.createMatch(manifest.players.min, 'install-check');
      await sandbox.viewsFor(match, match.players);
    } catch (e) {
      throw new InstallError('RULES_FAILED', [e instanceof SandboxError ? e.message : String(e)]);
    } finally {
      await sandbox.dispose();
    }
    fs.mkdirSync(idDir, { recursive: true });
    fs.rmSync(finalDir, { recursive: true, force: true }); // leftover of a crashed install (no store record)
    fs.renameSync(staging, finalDir);
  } catch (e) {
    fs.rmSync(staging, { recursive: true, force: true });
    if (fs.existsSync(idDir) && fs.readdirSync(idDir).length === 0) fs.rmdirSync(idDir);
    throw e;
  }
  if (existing) {
    opts.store.setPluginStatus(manifest.id, manifest.version, 'active');
    return { ...existing, status: 'active' };
  }
  const record: PluginRecord = { id: manifest.id, version: manifest.version, manifest, sha256, status: 'active', installedAt: Date.now() };
  opts.store.addPlugin(record);
  return record;
}
