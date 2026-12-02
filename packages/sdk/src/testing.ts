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
  const log: LoggedAction[] = [];
  const tryAct = (player: PlayerId, name: string, payload?: unknown): ApplyResult<S> => {
    const r = deterministic(() => applyAction(def, match, player, { name, payload }));
    if (r.ok) {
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
    view: (player) => deterministic(() => viewFor(def, match, player)),
  };
}
