import {
  applyAction,
  createMatch,
  createRandom,
  deterministic,
  ReplayError,
  seedToRngState,
  viewFor,
  type ActionIntent,
  type GameDefinition,
  type GameResult,
  type LoggedAction,
  type PlayerId,
  type Random,
} from '@webgames/engine';

export interface GameRecord {
  plugin: { id: string; version: string };
  seed: string;
  players: PlayerId[];
  actions: LoggedAction[];
  result: GameResult;
  source: 'human' | 'simulated';
}

/** v1: bots are omniscient on purpose (they get the full `state` as well as their `view`). */
export type Bot = (args: {
  state: unknown;
  view: unknown;
  player: PlayerId;
  legal: ActionIntent[];
  random: Random;
}) => ActionIntent;

export const randomBot: Bot = ({ legal, random }) => random.pick(legal);

export class SimulationError extends Error {
  constructor(
    readonly code: 'NO_LEGAL_ACTIONS_FN' | 'STALLED' | 'MAX_STEPS' | 'ILLEGAL_BOT_ACTION',
    readonly seed: string,
    detail: string,
  ) {
    super(`simulation failed (${code}) for seed ${seed}: ${detail}`);
    this.name = 'SimulationError';
  }
}

const key = (a: ActionIntent): string => JSON.stringify({ name: a.name, payload: a.payload });

export function* simulate(
  def: GameDefinition<unknown, unknown>,
  opts: {
    plugin: { id: string; version: string };
    games: number;
    players: number;
    seed: string;
    bot?: Bot;
    maxSteps?: number;
  },
): Generator<GameRecord> {
  const { legalActions } = def;
  const bot = opts.bot ?? randomBot;
  const maxSteps = opts.maxSteps ?? 10_000;
  if (!legalActions) throw new SimulationError('NO_LEGAL_ACTIONS_FN', opts.seed, 'def.legalActions is required');
  const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
  for (let i = 0; i < opts.games; i++) {
    const seed = `${opts.seed}:${i}`;
    yield deterministic(() => {
      const { random } = createRandom(seedToRngState(`${seed}:bots`));
      let match = createMatch(def, { playerCount: opts.players, seed });
      const actions: LoggedAction[] = [];
      while (!match.result) {
        const before = actions.length;
        for (const player of [...match.active].sort((a, b) => Number(a) - Number(b))) {
          if (match.result || !match.active.includes(player)) continue;
          const legal = legalActions(match.game, player);
          if (legal.length === 0) continue;
          if (actions.length >= maxSteps) throw new SimulationError('MAX_STEPS', seed, `over ${maxSteps} steps`);
          // isolated copies: a bot mutating them must not corrupt the game (also checks JSON-safety)
          const intent = bot({
            state: clone(match.game),
            view: clone(viewFor(def, match, player).view),
            player,
            legal: clone(legal),
            random,
          });
          if (!legal.some((l) => key(l) === key(intent))) {
            throw new SimulationError('ILLEGAL_BOT_ACTION', seed, `bot played ${key(intent)} (not in legalActions)`);
          }
          const r = applyAction(def, match, player, { name: intent.name, payload: intent.payload });
          if (!r.ok) throw new SimulationError('ILLEGAL_BOT_ACTION', seed, `${r.error.code}: ${r.error.message}`);
          match = r.match;
          actions.push({ player, name: intent.name, payload: intent.payload });
        }
        if (actions.length === before && !match.result) throw new SimulationError('STALLED', seed, 'no legal action for any active player');
      }
      return {
        plugin: opts.plugin,
        seed,
        players: Array.from({ length: opts.players }, (_, p) => String(p)),
        actions,
        result: match.result,
        source: 'simulated' as const,
      };
    });
  }
}

export interface ReplayStep {
  seq: number;
  player: PlayerId;
  action: ActionIntent;
  state: unknown;
  views: Record<PlayerId, unknown>;
  legalActions: Record<PlayerId, ActionIntent[]>;
}

/** Each step is captured BEFORE its action is applied; yielded data is deep-copied. */
export function* replaySteps(def: GameDefinition<unknown, unknown>, record: GameRecord): Generator<ReplayStep> {
  let match = deterministic(() => createMatch(def, { playerCount: record.players.length, seed: record.seed }));
  for (const [index, a] of record.actions.entries()) {
    const step = deterministic(() => {
      const views: Record<PlayerId, unknown> = {};
      const legal: Record<PlayerId, ActionIntent[]> = {};
      for (const p of record.players) {
        views[p] = viewFor(def, match, p).view;
        legal[p] = def.legalActions?.(match.game, p) ?? [];
      }
      return JSON.parse(JSON.stringify({
        seq: match.seq,
        player: a.player,
        action: { name: a.name, payload: a.payload },
        state: match.game,
        views,
        legalActions: legal,
      })) as ReplayStep; // JSON clone: state is JSON by engine contract (no structuredClone in lib)
    });
    yield step;
    const r = deterministic(() => applyAction(def, match, a.player, { name: a.name, payload: a.payload }));
    if (!r.ok) throw new ReplayError(index, r.error.code, r.error.message);
    match = r.match;
  }
}
