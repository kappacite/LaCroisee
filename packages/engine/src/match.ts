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

export function defineGame<S, V = S>(def: GameDefinition<S, V>): GameDefinition<S, V> {
  return def;
}

function turnContext(players: PlayerId[], active: PlayerId[], random: TurnContext['random']): TurnContext {
  return {
    players,
    random,
    get active() {
      return active;
    },
    setActive(next) {
      active.splice(0, active.length, ...next);
    },
    nextPlayer(from, step = 1) {
      const i = players.indexOf(from);
      if (i < 0) throw new RangeError(`unknown player: ${from}`);
      const n = players.length;
      return players[(((i + step) % n) + n) % n]!;
    },
  };
}

export function createMatch<S>(
  def: GameDefinition<S, unknown>,
  opts: { playerCount: number; seed: string },
): MatchState<S> {
  const players = Array.from({ length: opts.playerCount }, (_, i) => String(i));
  const active = players.slice(0, 1);
  const rng = createRandom(seedToRngState(opts.seed));
  const game = def.setup(turnContext(players, active, rng.random));
  const match: MatchState<S> = { game, players, active, seq: 0, rng: rng.state() };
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

  const validated = action.schema['~standard'].validate(intent.payload);
  if (validated instanceof Promise || typeof (validated as { then?: unknown }).then === 'function') {
    return fail('INVALID_PAYLOAD', 'async schemas are not supported');
  }
  const res = validated as { value?: unknown; issues?: readonly { message: string }[] };
  if (res.issues) return fail('INVALID_PAYLOAD', res.issues.map((i) => i.message).join('; '));

  const next = structuredClone(match);
  const rng = createRandom(next.rng);
  const ctx: ActionContext = {
    ...turnContext(next.players, next.active, rng.random),
    player,
    invalid(reason) {
      throw new InvalidMoveError(reason);
    },
  };
  try {
    action.apply(next.game, res.value, ctx);
  } catch (e) {
    if (e instanceof InvalidMoveError) return fail('INVALID_MOVE', e.message);
    throw e;
  }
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
