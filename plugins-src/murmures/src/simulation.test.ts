import { describe, expect, it } from 'vitest';
import { replaySteps, simulate, type GameRecord } from '@webgames/sdk/simulate';
import { deterministic, replay, type GameDefinition } from '@webgames/sdk';
import rules from './rules.js';

const game = rules as unknown as GameDefinition<unknown, unknown>;
const plugin = { id: 'murmures', version: '1.0.0' };

// Random guesses hit a neutral, opposing or trap cell most of the time: games are short (~25 steps).
const run = (players: number, games: number): GameRecord[] => {
  const records = [...simulate(game, { plugin, games, players, seed: 'murmures' })];
  expect(records).toHaveLength(games);
  for (const r of records) {
    // winners = one whole team: half the table, rounded
    expect([Math.floor(players / 2), Math.ceil(players / 2)]).toContain(r.result.winners.length);
  }
  return records;
};

describe('murmures simulation', () => {
  for (const [players, games] of [[4, 1000], [8, 200]] as const) {
    it(`${games} games at ${players} players all finish (random bot)`, () => {
      const records = run(players, games);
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
});
