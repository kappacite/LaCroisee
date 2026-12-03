// Runs a plugin's server/rules.js in a permission-restricted child process; plugin code never runs in this one.
// Protocol: child -> parent messages are JSON *strings* (never objects: an object could carry toJSON tricks or pose
// as an internal NODE_* message): { type: 'ready' } | { type: 'load-error', message } once, then for each request
// { id, op, args } -> { id, ok: true, value } | { id, ok: false, code: 'GAME_ERROR', message }. Anything else, or a
// string longer than MAX_WIRE, kills the child.
// ponytail: one process per plugin version; a pool if there are many games; isolated-vm if network must be
// covered by more than the runner's globals allowlist and the import hook (Node's permission model has no net).
// ponytail: result size is capped in the child (LIMITS.sandboxMaxMessageBytes) because built-in fork IPC cannot be
// capped on this side; a length-prefixed custom pipe is the upgrade path if the child itself is not trusted to cap.
import { fork, type ChildProcess } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { ActionIntent, ApplyResult, MatchState, PlayerId, PlayerView } from '@webgames/engine';
import { z } from 'zod';
import { LIMITS } from '../limits.js';

export type SandboxErrorCode = 'TIMEOUT' | 'CRASHED' | 'LOAD_FAILED' | 'GAME_ERROR';

export class SandboxError extends Error {
  constructor(
    readonly code: SandboxErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'SandboxError';
  }
}

export interface RulesSandbox {
  createMatch(playerCount: number, seed: string): Promise<MatchState<unknown>>;
  applyAction(match: MatchState<unknown>, player: PlayerId, intent: ActionIntent): Promise<ApplyResult<unknown>>;
  viewsFor(match: MatchState<unknown>, players: PlayerId[]): Promise<Record<PlayerId, PlayerView<unknown>>>;
  /** null when the game provides no legalActions */
  legalActions(match: MatchState<unknown>, player: PlayerId): Promise<ActionIntent[] | null>;
  dispose(): Promise<void>;
  /** pid of the live child process, if any (diagnostics, tests) */
  readonly pid: number | undefined;
}

/** dist/sandbox-runner.mjs, next to the compiled dist/sandbox/ directory */
export function defaultRunnerPath(): string {
  return fileURLToPath(new URL('../sandbox-runner.mjs', import.meta.url));
}

const STDERR_MAX = 4096;
const MAX_WIRE = LIMITS.sandboxMaxMessageBytes * 3;
const Reply = z.union([
  z.strictObject({ type: z.literal('ready') }),
  z.strictObject({ type: z.literal('load-error'), message: z.string() }),
  z.strictObject({ id: z.number(), ok: z.literal(true), value: z.unknown() }),
  z.strictObject({ id: z.number(), ok: z.literal(false), code: z.literal('GAME_ERROR'), message: z.string() }),
]);
type Reply = z.infer<typeof Reply>;

// a missing file stays as is: it fails at load (LOAD_FAILED) rather than throwing here
const real = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};

export function createSandbox(opts: {
  rulesPath: string;
  runnerPath: string;
  callTimeoutMs?: number;
  memoryMb?: number;
}): RulesSandbox {
  // the ESM loader realpaths the rules URL: resolve symlinks so the fs-read grant and import hook match
  const rulesPath = real(resolve(opts.rulesPath));
  const runnerPath = real(resolve(opts.runnerPath));
  const hookPath = join(dirname(runnerPath), 'block-imports.mjs');
  const timeoutMs = opts.callTimeoutMs ?? LIMITS.sandboxCallMs;
  const memoryMb = opts.memoryMb ?? LIMITS.sandboxMemoryMb;

  let child: ChildProcess | undefined;
  let starting: Promise<ChildProcess> | undefined;
  let stderr = '';
  let queue: Promise<unknown> = Promise.resolve();
  let nextId = 0;
  let disposed = false;

  const tail = () => (stderr.trim() ? `\n--- rules stderr ---\n${stderr.trim()}` : '');
  const dead = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;

  function kill(c: ChildProcess): void {
    c.kill('SIGKILL');
    if (child === c) {
      child = undefined;
      starting = undefined;
    }
  }

  /** a valid reply, or undefined after killing a child that sent anything else */
  function decode(c: ChildProcess, raw: unknown): Reply | undefined {
    if (typeof raw === 'string' && raw.length <= MAX_WIRE) {
      try {
        const r = Reply.safeParse(JSON.parse(raw));
        if (r.success) return r.data;
      } catch {
        // invalid JSON: fall through
      }
    }
    kill(c);
    return undefined;
  }
  const invalid = () => `rules process sent an invalid message${tail()}`;

  function start(): Promise<ChildProcess> {
    stderr = '';
    const c = fork(runnerPath, [pathToFileURL(rulesPath).href], {
      execArgv: [
        '--permission',
        `--allow-fs-read=${runnerPath}`,
        `--allow-fs-read=${hookPath}`,
        `--allow-fs-read=${rulesPath}`,
        '--disallow-code-generation-from-strings',
        `--max-old-space-size=${memoryMb}`,
        '--import',
        pathToFileURL(hookPath).href,
      ],
      // no inherited secrets (ADMIN_TOKEN...) nor NODE_OPTIONS that could loosen the flags above
      env: {},
      serialization: 'json',
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    });
    child = c;
    c.on('error', () => {}); // spawn/IPC errors surface as 'close'; an unhandled 'error' would crash the server
    c.stderr?.on('data', (d: Buffer) => {
      stderr = (stderr + d.toString()).slice(-STDERR_MAX);
    });
    c.on('close', () => {
      if (child === c) {
        child = undefined;
        starting = undefined;
      }
    });
    return new Promise((ok, fail) => {
      const done = (err?: SandboxError) => {
        clearTimeout(timer);
        c.off('message', onMessage);
        c.off('close', onClose);
        if (err) {
          kill(c);
          fail(err);
        } else ok(c);
      };
      const timer = setTimeout(() => done(new SandboxError('LOAD_FAILED', `rules did not load within ${timeoutMs} ms`)), timeoutMs);
      const onMessage = (raw: unknown) => {
        const m = decode(c, raw);
        if (!m) done(new SandboxError('LOAD_FAILED', invalid()));
        else if ('type' in m && m.type === 'ready') done();
        else if ('type' in m) done(new SandboxError('LOAD_FAILED', `${m.message.slice(0, 1000)}${tail()}`));
      };
      const onClose = () => done(new SandboxError(disposed ? 'CRASHED' : 'LOAD_FAILED', `rules process exited while loading${tail()}`));
      c.on('message', onMessage);
      c.on('close', onClose);
    });
  }

  async function exec(op: string, args: unknown[]): Promise<unknown> {
    if (disposed) throw new SandboxError('CRASHED', 'sandbox disposed');
    starting ??= start();
    const c = await starting;
    return new Promise((ok, fail) => {
      const id = ++nextId;
      const done = (settle: () => void) => {
        clearTimeout(timer);
        c.off('message', onMessage);
        c.off('close', onClose);
        settle();
      };
      const timer = setTimeout(() => {
        kill(c);
        done(() => fail(new SandboxError('TIMEOUT', `${op} exceeded ${timeoutMs} ms`)));
      }, timeoutMs);
      const onMessage = (raw: unknown) => {
        const m = decode(c, raw);
        if (!m) return done(() => fail(new SandboxError('CRASHED', invalid())));
        if (!('id' in m) || m.id !== id) return;
        if (m.ok) done(() => ok(m.value));
        else done(() => fail(new SandboxError('GAME_ERROR', m.message.slice(0, 1000))));
      };
      const onClose = () => done(() => fail(new SandboxError('CRASHED', `rules process died during ${op}${tail()}`)));
      c.on('message', onMessage);
      c.on('close', onClose);
      if (dead(c) || !c.connected) return onClose();
      c.send({ id, op, args });
    });
  }

  // FIFO: one request in flight per sandbox
  function call<T>(op: string, args: unknown[]): Promise<T> {
    const run = queue.then(() => exec(op, args));
    queue = run.catch(() => {});
    return run as Promise<T>;
  }

  return {
    createMatch: (playerCount, seed) => call('createMatch', [playerCount, seed]),
    applyAction: (match, player, intent) => call('applyAction', [match, player, intent]),
    viewsFor: (match, players) => call('viewsFor', [match, players]),
    legalActions: (match, player) => call('legalActions', [match, player]),
    get pid() {
      return child?.pid;
    },
    async dispose() {
      disposed = true;
      const c = child;
      if (!c) return;
      kill(c);
      if (!dead(c)) await new Promise((r) => c.once('exit', r));
    },
  };
}
