import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type { ServerConfig } from './config.js';
import { createHttpServer } from './http/server.js';
import { InstallError } from './plugins/installer.js';
import { createRegistry, type PluginRegistry } from './plugins/registry.js';
import { createRoomService } from './rooms/rooms.js';
import { defaultRunnerPath } from './sandbox/sandbox.js';
import { createSqliteStore } from './store/sqlite.js';
import { attachWebSocket } from './ws/transport.js';

export interface RunningServer {
  url: string;
  close(): Promise<void>;
}
export type Logger = (level: 'info' | 'warn' | 'error', msg: string, data?: Record<string, unknown>) => void;

const DAY_MS = 86_400_000;
const PURGE_EVERY_MS = 6 * 3_600_000;

const jsonLog: Logger = (level, msg, data) => {
  process.stdout.write(`${JSON.stringify({ ts: new Date().toISOString(), level, msg, ...data })}\n`);
};

/** Installs `<dataDir>/inbox/*.zip` one at a time: success deletes the zip, failure renames it `.zip.rejected`. */
async function processInbox(dir: string, registry: PluginRegistry, log: Logger): Promise<void> {
  fs.mkdirSync(dir, { recursive: true });
  for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.zip')).sort()) {
    const file = path.join(dir, name);
    try {
      const rec = await registry.install(fs.readFileSync(file));
      fs.rmSync(file);
      log('info', 'inbox: plugin installé', { file: name, id: rec.id, version: rec.version });
    } catch (e) {
      fs.renameSync(file, `${file}.rejected`);
      if (e instanceof InstallError) log('warn', 'inbox: zip rejeté', { file: name, code: e.code, errors: e.errors });
      else log('warn', 'inbox: zip rejeté', { file: name, error: e instanceof Error ? e.message : String(e) });
    }
  }
}

/** Installs `*.zip` of a read-only folder; never moves/deletes files, never throws. Same sha = no-op. */
async function installBundled(dir: string, registry: PluginRegistry, log: Logger): Promise<void> {
  let names: string[];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith('.zip')).sort();
  } catch (e) {
    log('warn', 'jeux embarqués: dossier illisible', { dir, error: e instanceof Error ? e.message : String(e) });
    return;
  }
  for (const name of names) {
    try {
      await registry.install(fs.readFileSync(path.join(dir, name)));
    } catch (e) {
      if (e instanceof InstallError && e.code === 'ALREADY_INSTALLED') {
        log('warn', 'jeu embarqué modifié sans changer de version', { file: name, code: e.code, error: e.message });
      } else if (e instanceof InstallError) log('warn', 'jeu embarqué rejeté', { file: name, code: e.code, errors: e.errors });
      else log('warn', 'jeu embarqué rejeté', { file: name, error: e instanceof Error ? e.message : String(e) });
    }
  }
}

export async function startServer(
  config: ServerConfig,
  opts: { runnerPath?: string; now?: () => number; log?: Logger } = {},
): Promise<RunningServer> {
  const log = opts.log ?? jsonLog;
  const now = opts.now ?? Date.now;
  // adapters for the (msg, detail) loggers of rooms/http/ws; detail may hold tokens, so only the message is kept
  const legacy = (msg: string, detail?: unknown) =>
    log('error', msg, detail instanceof Error ? { error: detail.message } : undefined);

  fs.mkdirSync(path.join(config.dataDir, 'plugins'), { recursive: true });
  const store = createSqliteStore(path.join(config.dataDir, 'webgames.db'));
  const registry = createRegistry({ dataDir: config.dataDir, store, runnerPath: opts.runnerPath ?? defaultRunnerPath() });
  let timer: NodeJS.Timeout | undefined;
  let wsClose: (() => Promise<void>) | undefined;
  let server: ReturnType<typeof createHttpServer> | undefined;
  let closed: Promise<void> | undefined;

  const close = (): Promise<void> =>
    (closed ??= (async () => {
      clearInterval(timer);
      await wsClose?.();
      if (server?.listening) {
        const done = new Promise<void>((r) => server!.close(() => r()));
        server.closeAllConnections();
        await done;
      }
      await registry.dispose();
      store.close();
    })());

  try {
    if (config.bundledPluginsDir) await installBundled(config.bundledPluginsDir, registry, log);
    await processInbox(path.join(config.dataDir, 'inbox'), registry, log);

    const purge = () => {
      const n = store.purgeAbandoned(now() - config.purgeAfterDays * DAY_MS);
      if (n > 0) log('info', 'purge: salons abandonnés supprimés', { count: n });
    };
    purge();
    timer = setInterval(() => {
      try {
        purge();
      } catch (e) {
        log('error', 'purge: échec', { error: e instanceof Error ? e.message : String(e) });
      }
    }, PURGE_EVERY_MS);
    timer.unref();

    const rooms = createRoomService({ store, registry, now, log: legacy });
    server = createHttpServer({ config, registry, rooms, log: legacy });
    server.requestTimeout = 30_000;
    server.headersTimeout = 10_000;
    wsClose = attachWebSocket(server, { rooms, config, log: legacy }).close;

    const srv = server;
    await new Promise<void>((resolve, reject) => {
      srv.once('error', reject);
      srv.listen(config.port, config.host, () => {
        srv.off('error', reject);
        resolve();
      });
    });
    const host = config.host === '0.0.0.0' ? '127.0.0.1' : config.host;
    const url = `http://${host}:${(srv.address() as AddressInfo).port}`;
    log('info', 'serveur démarré', { url, webDir: config.webDir });
    if (!config.webDir) log('warn', "site web absent : seule l'API répond");
    return { url, close };
  } catch (e) {
    await close();
    throw e;
  }
}
