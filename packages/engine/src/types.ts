import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { Random, RngState } from './random.js';

export type PlayerId = string; // seats "0".."n-1"
export interface GameResult {
  winners: PlayerId[];
  scores?: Record<PlayerId, number>;
}
export interface ActionIntent {
  name: string;
  payload: unknown;
}
export interface LoggedAction extends ActionIntent {
  player: PlayerId;
}
export interface TurnContext {
  readonly players: readonly PlayerId[];
  readonly random: Random;
  readonly active: readonly PlayerId[];
  setActive(players: readonly PlayerId[]): void;
  /** Negative step = reverse direction, modulo players.length. Throws RangeError if `from` is not a player. */
  nextPlayer(from: PlayerId, step?: number): PlayerId;
}
export interface ActionContext extends TurnContext {
  readonly player: PlayerId;
  invalid(reason: string): never;
}
export interface ActionDef<S, P> {
  schema: StandardSchemaV1<unknown, P>;
  apply(draft: S, payload: P, ctx: ActionContext): void;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface GameDefinition<S, V = S, A extends Record<string, unknown> = Record<string, any>> {
  setup(ctx: TurnContext): S; // default active = [players[0]]
  actions: { [K in keyof A]: ActionDef<S, A[K]> };
  playerView(state: S, player: PlayerId): V;
  endIf?(state: S): GameResult | undefined;
  legalActions?(state: S, player: PlayerId): ActionIntent[];
}
export interface MatchState<S> {
  game: S;
  players: PlayerId[];
  active: PlayerId[];
  seq: number;
  rng: RngState;
  result?: GameResult;
}
export type ActionErrorCode =
  | 'GAME_OVER'
  | 'NOT_ACTIVE'
  | 'UNKNOWN_ACTION'
  | 'INVALID_PAYLOAD'
  | 'INVALID_MOVE';
export type ApplyResult<S> =
  | { ok: true; match: MatchState<S> }
  | { ok: false; error: { code: ActionErrorCode; message: string } };
export interface PlayerView<V> {
  view: V;
  me: PlayerId;
  active: PlayerId[];
  seq: number;
  result?: GameResult;
}
