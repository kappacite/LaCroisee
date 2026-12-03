import { describe, expect, it } from 'vitest';
import { replaySteps, simulate, type Bot, type GameRecord } from '@webgames/sdk/simulate';
import { deterministic, replay, type GameDefinition } from '@webgames/sdk';
import rules from './rules.js';

const game = rules as unknown as GameDefinition<unknown, unknown>;
const plugin = { id: 'ricochet', version: '1.0.0' };

// The pure random bot draws so often that games average ~950 steps (~90 ms each):
// 1400 such games would take ~2 min. This bot still picks at random, but plays when it can.
const eager: Bot = ({ legal, random }) => {
  const plays = legal.filter((a) => a.name === 'play');
  return random.pick(plays.length > 0 ? plays : legal);
};

const run = (players: number, games: number, bot?: Bot): GameRecord[] => {
  const records = [...simulate(game, { plugin, games, players, seed: 'ricochet', bot })];
  expect(records).toHaveLength(games);
  for (const r of records) expect(r.result.winners).toHaveLength(1);
  return records;
};

describe('ricochet simulation', () => {
  for (const [players, games] of [[2, 200], [4, 1000], [10, 200]] as const) {
    it(`${games} games at ${players} players all finish (eager random bot)`, () => {
      const records = run(players, games, eager);
      if (players !== 4) return;
      for (const r of records.slice(0, 50)) {
        let steps = 0;
        for (const st of replaySteps(game, r)) {
          expect(st.legalActions[st.player]).toContainEqual(st.action);
          steps++;
        }
        expect(steps).toBe(r.actions.length);
        const end = deterministic(() => replay(game, { playerCount: players, seed: r.seed }, r.actions));
        expect(end.result).toEqual(r.result);
      }
    }, 60_000);
  }

  it('card conservation: 108 unique cards after every action', () => {
    type S = { hands: Record<string, { id: number }[]>; pile: { draw: { id: number }[]; discard: { id: number }[] } };
    const check = (st: unknown) => {
      const s = st as S;
      const ids = [...Object.values(s.hands).flat(), ...s.pile.draw, ...s.pile.discard].map((c) => c.id);
      expect(ids).toHaveLength(108);
      expect(new Set(ids).size).toBe(108);
    };
    for (const r of simulate(game, { plugin, games: 20, players: 4, seed: 'conservation' })) {
      for (const st of replaySteps(game, r)) check(st.state); // state before each action
      check(deterministic(() => replay(game, { playerCount: 4, seed: r.seed }, r.actions)).game); // after the last
    }
  }, 60_000);

  it('long games with the pure random bot (heavy drawing, reshuffles) also finish', () => {
    for (const players of [2, 4, 10]) run(players, 10);
  }, 60_000);
});
