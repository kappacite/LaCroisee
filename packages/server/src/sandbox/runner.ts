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
import { LIMITS } from '../limits.js';

// capture everything the runner needs before game code exists: game code can replace JSON.*, String.prototype.*
// and the like, and never sees process
const proc = process;
const send = proc.send!.bind(proc);
const rulesUrl = proc.argv[2]!;
const stringify = JSON.stringify;
const toStr = String;
const slice = Function.prototype.call.bind(String.prototype.slice) as (s: string, start: number, end: number) => string;
const MAX = LIMITS.sandboxMaxMessageBytes;

const thrower = (api: string) => (): never => {
  throw new Error(`${api} is not available to game rules`);
};
const lock = (obj: object, key: string, api = key) =>
  Object.defineProperty(obj, key, { get: thrower(api), set: thrower(api), configurable: false });

// ALLOWLIST of globals game code may see: ECMAScript intrinsics plus a few pure host APIs. Everything else Node
// installs (process, Buffer, console streams, fetch/WebSocket, timers, crypto, performance, MessageChannel,
// WebAssembly, navigator...) is deleted: a single reachable host object can be a way out (e.g. console._stderr
// is a net.Socket whose constructor connects anywhere).
const ALLOWED_GLOBALS: readonly string[] = [
  'globalThis', 'Infinity', 'NaN', 'undefined',
  'Object', 'Function', 'Array', 'Number', 'Boolean', 'String', 'Symbol', 'BigInt', 'Date', 'Promise', 'RegExp',
  'Error', 'AggregateError', 'EvalError', 'RangeError', 'ReferenceError', 'SyntaxError', 'TypeError', 'URIError',
  'SuppressedError', 'JSON', 'Math', 'Intl', 'Reflect', 'Proxy', 'Iterator',
  'Map', 'Set', 'WeakMap', 'WeakSet',
  'ArrayBuffer', 'DataView', 'Uint8Array', 'Int8Array', 'Uint16Array', 'Int16Array', 'Uint32Array', 'Int32Array',
  'BigUint64Array', 'BigInt64Array', 'Uint8ClampedArray', 'Float16Array', 'Float32Array', 'Float64Array',
  'parseFloat', 'parseInt', 'isFinite', 'isNaN', 'decodeURI', 'decodeURIComponent', 'encodeURI',
  'encodeURIComponent', 'escape', 'unescape',
  'structuredClone', 'queueMicrotask', 'TextEncoder', 'TextDecoder', 'URL', 'URLSearchParams', 'atob', 'btoa',
  'console', // replaced below by inert no-ops
];
const allowed = new Set<PropertyKey>([...ALLOWED_GLOBALS, Symbol.toStringTag]);
for (const k of Reflect.ownKeys(globalThis)) {
  if (!allowed.has(k) && !Reflect.deleteProperty(globalThis, k)) throw new Error(`cannot remove global ${String(k)}`);
}
const noop = () => {};
const inertConsole = Object.freeze(
  Object.fromEntries(
    ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'dirxml', 'table', 'assert', 'count', 'countReset',
      'group', 'groupCollapsed', 'groupEnd', 'time', 'timeEnd', 'timeLog', 'clear'].map((k) => [k, noop]),
  ),
);
Object.defineProperty(globalThis, 'console', { value: inertConsole, writable: false, configurable: false });
// rules capturing these at load would otherwise dodge deterministic(); the runner itself never needs them
Math.random = thrower('Math.random');
Date.now = thrower('Date.now');
// unreachable now (process is gone from globalThis); kept as defence in depth
const p = proc as unknown as Record<string, unknown>;
for (const k of ['binding', '_linkedBinding', 'dlopen', 'getBuiltinModule']) {
  p[k] = thrower(`process.${k}`);
}
// no prototype-level toJSON: game state serialises as the engine computed it (own toJSON still can, but the
// final wire string is what gets length-checked, so that only changes the game's own data)
for (const proto of [Object, Array, String, Number, Boolean, BigInt, Function].map((c) => c.prototype)) {
  Object.defineProperty(proto, 'toJSON', { value: undefined, writable: false, configurable: false });
}
// env is {} already (see sandbox.ts); Node's module loader still reads it, so it is locked once rules are loaded
// a stray promise rejection from game code must not take the process down
proc.on('unhandledRejection', () => {});

type Def = GameDefinition<unknown, unknown>;
// Wire format: every message is a JSON *string* built here and length-checked as sent. Node passes a string
// primitive through untouched (no toJSON, never mistaken for an internal NODE_* message); sandbox.ts validates it.
const wire = (envelope: object): string | undefined => {
  try {
    const out: unknown = stringify(envelope);
    return typeof out === 'string' && out.length <= MAX ? out : undefined;
  } catch {
    return undefined;
  }
};
const message = (e: unknown): string => {
  try {
    return slice(toStr(e instanceof Error ? e.message : e), 0, 500);
  } catch {
    return 'unknown error';
  }
};
const gameError = (id: number, e: unknown): string =>
  wire({ id, ok: false, code: 'GAME_ERROR', message: message(e) }) ??
  `{"id":${id},"ok":false,"code":"GAME_ERROR","message":"unserialisable error"}`;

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
    send(wire({ type: 'load-error', message: message(e) }) ?? '{"type":"load-error","message":"unserialisable error"}');
    return undefined;
  }
}

const def = await load();
if (def) {
  lock(proc, 'env', 'process.env');
  proc.on('message', (msg: { id: number; op: string; args: unknown[] }) => {
    const { id, op, args } = msg;
    if (typeof id !== 'number') return;
    let out: unknown;
    try {
      const fn = Object.hasOwn(ops, op) ? ops[op] : undefined;
      if (!fn) throw new Error(`unknown op: ${op}`);
      // serialise under deterministic() too: own toJSON methods are game code
      out = deterministic(() => stringify({ id, ok: true, value: fn(def, args) ?? null }));
    } catch (e) {
      return send(gameError(id, e));
    }
    // the parent cannot cap fork IPC messages, so the child refuses to send big ones. String length (UTF-16 units)
    // is the one measure game code cannot tamper with: at most 3x that in UTF-8 bytes.
    if (typeof out !== 'string') send(gameError(id, 'résultat non sérialisable'));
    else if (out.length > MAX) send(gameError(id, 'résultat trop volumineux'));
    else send(out);
  });
  send('{"type":"ready"}');
}
