import { createRandom, seedToRngState } from './random.js';
import type {
  ActionContext,
  ActionErrorCode,
  ActionIntent,
  ApplyResult,
  GameDefinition,
  MatchState,
  PlayerId,
  PlayerView,
  TurnContext,
} from './types.js';

// Global in Node and browsers; not in lib ES2023 (no DOM/node types in this package).
declare function structuredClone<T>(value: T): T;

class InvalidMoveError extends Error {}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function defineGame<S, V = S, A extends Record<string, unknown> = Record<string, any>>(
  def: GameDefinition<S, V, A>,
): GameDefinition<S, V, A> {
  return def;
}

function turnContext(
  players: readonly PlayerId[],
  initialActive: readonly PlayerId[],
  random: TurnContext['random'],
) {
  const frozenPlayers = Object.freeze([...players]);
  let current: PlayerId[] = [...initialActive];
  const ctx: TurnContext = {
    players: frozenPlayers,
    random,
    // copies: game state must never alias engine-owned arrays
    get active() {
      return [...current];
    },
    setActive(next) {
      const copy = [...next];
      for (const p of copy) if (!frozenPlayers.includes(p)) throw new RangeError(`unknown player: ${p}`);
      if (new Set(copy).size !== copy.length) throw new RangeError('duplicate player in setActive');
      current = copy;
    },
    nextPlayer(from, step = 1) {
      const i = frozenPlayers.indexOf(from);
      if (i < 0) throw new RangeError(`unknown player: ${from}`);
      const n = frozenPlayers.length;
      return frozenPlayers[(((i + step) % n) + n) % n]!;
    },
  };
  return { ctx, active: () => [...current] };
}

export function createMatch<S>(
  def: GameDefinition<S, unknown>,
  opts: { playerCount: number; seed: string },
): MatchState<S> {
  if (!Number.isInteger(opts.playerCount) || opts.playerCount < 1) {
    throw new RangeError(`playerCount must be an integer >= 1, got ${opts.playerCount}`);
  }
  const players = Array.from({ length: opts.playerCount }, (_, i) => String(i));
  const rng = createRandom(seedToRngState(opts.seed));
  const tc = turnContext(players, players.slice(0, 1), rng.random);
  const game = def.setup(tc.ctx);
  const match: MatchState<S> = { game, players, active: tc.active(), seq: 0, rng: rng.state() };
  const result = def.endIf?.(game);
  if (result) {
    match.result = result;
    match.active = [];
  }
  return match;
}

export function applyAction<S>(
  def: GameDefinition<S, unknown>,
  match: MatchState<S>,
  player: PlayerId,
  intent: ActionIntent,
): ApplyResult<S> {
  const fail = (code: ActionErrorCode, message: string): ApplyResult<S> => ({
    ok: false,
    error: { code, message },
  });
  if (match.result) return fail('GAME_OVER', 'game is over');
  if (!match.active.includes(player)) return fail('NOT_ACTIVE', `player ${player} is not active`);
  const action = Object.hasOwn(def.actions, intent.name) ? def.actions[intent.name] : undefined;
  if (!action) return fail('UNKNOWN_ACTION', `unknown action: ${intent.name}`);

  // validate a private copy: the validated value must not alias the caller's payload
  let raw: unknown;
  try {
    raw = structuredClone(intent.payload);
  } catch {
    return fail('INVALID_PAYLOAD', 'payload is not cloneable');
  }
  const validated = action.schema['~standard'].validate(raw);
  if (validated === null || typeof validated !== 'object') {
    return fail('INVALID_PAYLOAD', 'schema returned no result');
  }
  if (validated instanceof Promise || typeof (validated as { then?: unknown }).then === 'function') {
    return fail('INVALID_PAYLOAD', 'async schemas are not supported');
  }
  const res = validated as { value?: unknown; issues?: readonly { message: string }[] };
  if (res.issues) return fail('INVALID_PAYLOAD', res.issues.map((i) => i.message).join('; '));

  const next = structuredClone(match);
  const rng = createRandom(next.rng);
  const tc = turnContext(next.players, next.active, rng.random);
  let invalidReason: string | undefined;
  const ctx: ActionContext = {
    get players() {
      return tc.ctx.players;
    },
    random: tc.ctx.random,
    get active() {
      return tc.ctx.active;
    },
    setActive: tc.ctx.setActive,
    nextPlayer: tc.ctx.nextPlayer,
    player,
    invalid(reason) {
      // remembered so a game that catches the throw still gets its move rejected
      invalidReason ??= reason;
      throw new InvalidMoveError(reason);
    },
  };
  try {
    action.apply(next.game, res.value, ctx);
  } catch (e) {
    if (e instanceof InvalidMoveError) return fail('INVALID_MOVE', e.message);
    throw e;
  }
  if (invalidReason !== undefined) return fail('INVALID_MOVE', invalidReason);
  next.active = tc.active();
  next.seq += 1;
  next.rng = rng.state();
  const result = def.endIf?.(next.game);
  if (result) {
    next.result = result;
    next.active = [];
  }
  return { ok: true, match: next };
}

export function viewFor<S, V>(def: GameDefinition<S, V>, match: MatchState<S>, player: PlayerId): PlayerView<V> {
  return {
    view: def.playerView(match.game, player),
    me: player,
    active: match.active,
    seq: match.seq,
    result: match.result,
  };
}
