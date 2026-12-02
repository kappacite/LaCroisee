// Entry of the rules child process (bundled with the engine into one import-free file by scripts/build-runner.mjs).
// Started by sandbox.ts with --permission, no code generation from strings, and block-imports.mjs preloaded.
// argv: [rulesFileUrl]. Protocol: see sandbox.ts.
import {
  applyAction,
  createMatch,
  deterministic,
  viewFor,
  type ActionIntent,
  type GameDefinition,
  type MatchState,
  type PlayerId,
} from '@webgames/engine';

// capture IPC before anything is neutralised: game code never sees process
const proc = process;
const send = proc.send!.bind(proc);
const rulesUrl = proc.argv[2]!;

const thrower = (api: string) => (): never => {
  throw new Error(`${api} is not available to game rules`);
};
const lock = (obj: object, key: string, api = key) =>
  Object.defineProperty(obj, key, { get: thrower(api), set: thrower(api), configurable: false });

const g = globalThis as Record<string, unknown>;
for (const k of ['fetch', 'WebSocket', 'XMLHttpRequest', 'EventSource']) {
  Object.defineProperty(g, k, { value: thrower(k), writable: false, configurable: false });
}
// rules capturing these at load would otherwise dodge deterministic(); the runner itself never needs them
Math.random = thrower('Math.random');
Date.now = thrower('Date.now');
const c = g.crypto as Crypto;
c.getRandomValues = thrower('crypto.getRandomValues') as Crypto['getRandomValues'];
c.randomUUID = thrower('crypto.randomUUID') as Crypto['randomUUID'];
performance.now = thrower('performance.now');
const p = proc as unknown as Record<string, unknown>;
for (const k of ['binding', '_linkedBinding', 'dlopen', 'getBuiltinModule']) {
  p[k] = thrower(`process.${k}`);
}
// env is {} already (see sandbox.ts); Node's module loader still reads it, so it is locked once rules are loaded
lock(g, 'process');
// a stray promise rejection from game code must not take the process down
proc.on('unhandledRejection', () => {});

type Def = GameDefinition<unknown, unknown>;
const message = (e: unknown): string => {
  try {
    return e instanceof Error ? e.message : String(e);
  } catch {
    return 'unknown error';
  }
};

const ops: Record<string, (def: Def, args: unknown[]) => unknown> = {
  createMatch: (def, [playerCount, seed]) => createMatch(def, { playerCount: playerCount as number, seed: seed as string }),
  applyAction: (def, [match, player, intent]) =>
    applyAction(def, match as MatchState<unknown>, player as PlayerId, intent as ActionIntent),
  viewsFor: (def, [match, players]) =>
    Object.fromEntries((players as PlayerId[]).map((pl) => [pl, viewFor(def, match as MatchState<unknown>, pl)])),
  legalActions: (def, [match, player]) =>
    def.legalActions ? def.legalActions((match as MatchState<unknown>).game, player as PlayerId) : null,
};

// on failure: report and stay idle; the parent kills this process (exiting here could drop the message)
async function load(): Promise<Def | undefined> {
  try {
    const def = ((await import(rulesUrl)) as { default?: Def }).default;
    if (typeof def?.setup !== 'function' || typeof def.actions !== 'object' || typeof def.playerView !== 'function') {
      throw new Error('rules module has no valid default game definition');
    }
    return def;
  } catch (e) {
    send({ type: 'load-error', message: message(e) });
    return undefined;
  }
}

const def = await load();
if (def) {
  lock(proc, 'env', 'process.env');
  proc.on('message', (msg: { id: number; op: string; args: unknown[] }) => {
    const { id, op, args } = msg;
    try {
      const fn = Object.hasOwn(ops, op) ? ops[op] : undefined;
      if (!fn) throw new Error(`unknown op: ${op}`);
      // serialise under deterministic() too: toJSON methods are game code
      const value: unknown = deterministic(() => JSON.parse(JSON.stringify(fn(def, args) ?? null)));
      send({ id, ok: true, value });
    } catch (e) {
      send({ id, ok: false, code: 'GAME_ERROR', message: message(e) });
    }
  });
  send({ type: 'ready' });
}
