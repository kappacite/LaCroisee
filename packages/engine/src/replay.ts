import { applyAction, createMatch } from './match.js';
import type { ActionErrorCode, GameDefinition, LoggedAction, MatchState } from './types.js';

export class ReplayError extends Error {
  constructor(
    readonly index: number,
    readonly code: ActionErrorCode,
    detail: string,
  ) {
    super(`replay failed at action ${index} (${code}): ${detail}`);
    this.name = 'ReplayError';
  }
}

export function replay<S>(
  def: GameDefinition<S, unknown>,
  opts: { playerCount: number; seed: string },
  actions: readonly LoggedAction[],
): MatchState<S> {
  let match = createMatch(def, opts);
  actions.forEach((a, i) => {
    const r = applyAction(def, match, a.player, { name: a.name, payload: a.payload });
    if (!r.ok) throw new ReplayError(i, r.error.code, r.error.message);
    match = r.match;
  });
  return match;
}
