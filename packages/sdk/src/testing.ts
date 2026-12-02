import {
  applyAction,
  createMatch,
  deterministic,
  viewFor,
  type ApplyResult,
  type GameDefinition,
  type GameResult,
  type LoggedAction,
  type MatchState,
  type PlayerId,
  type PlayerView,
} from '@webgames/engine';

// No node:util here: plugins typecheck this file from source with `types: []`.
function isJson(x: unknown): boolean {
  if (x === null || typeof x === 'string' || typeof x === 'boolean') return true;
  if (typeof x === 'number') return Number.isFinite(x) && !Object.is(x, -0);
  if (Array.isArray(x)) return Object.keys(x).length === x.length && x.every(isJson);
  if (typeof x !== 'object') return false;
  const proto = Object.getPrototypeOf(x);
  return (proto === Object.prototype || proto === null) && Object.values(x).every(isJson);
}

function assertJson<T>(what: string, x: T): T {
  if (!isJson(x)) {
    throw new Error(
      `${what} is not JSON-safe: use plain objects/arrays, numbers, strings, booleans and null (no Map/Set/Date/undefined/class instances)`,
    );
  }
  return x;
}

export interface TestMatch<S, V> {
  readonly match: MatchState<S>;
  readonly state: S;
  readonly active: PlayerId[];
  readonly result?: GameResult;
  /** Throws (message contains code + message) if the action is rejected. */
  act(player: PlayerId, name: string, payload?: unknown): void;
  /** Does not advance the match when !ok. */
  tryAct(player: PlayerId, name: string, payload?: unknown): ApplyResult<S>;
  view(player: PlayerId): PlayerView<V>;
  log: LoggedAction[];
}

export function createTestMatch<S, V>(
  def: GameDefinition<S, V>,
  opts: { players: number; seed?: string },
): TestMatch<S, V> {
  let match = deterministic(() => createMatch(def, { playerCount: opts.players, seed: opts.seed ?? 'test' }));
  assertJson('state after setup', match.game);
  const log: LoggedAction[] = [];
  const tryAct = (player: PlayerId, name: string, payload?: unknown): ApplyResult<S> => {
    const r = deterministic(() => applyAction(def, match, player, { name, payload }));
    if (r.ok) {
      assertJson(`state after action ${name}`, r.match.game);
      match = r.match;
      log.push({ player, name, payload });
    }
    return r;
  };
  return {
    get match() { return match; },
    get state() { return match.game; },
    get active() { return match.active; },
    get result() { return match.result; },
    log,
    tryAct,
    act(player, name, payload) {
      const r = tryAct(player, name, payload);
      if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
    },
    view(player) {
      const v = deterministic(() => viewFor(def, match, player));
      assertJson(`view for player ${player}`, v.view);
      return v;
    },
  };
}
