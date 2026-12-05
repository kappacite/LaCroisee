import { describe, expect, it } from 'vitest';
import { replaySteps, simulate } from '@webgames/sdk/simulate';
import { deterministic, replay, type GameDefinition } from '@webgames/sdk';
import rules from './rules.ts';

const game = rules as unknown as GameDefinition<unknown, unknown>;
const plugin = { id: 'caravane', version: '1.0.0' };

describe('caravane simulation', () => {
  for (const players of [2, 3, 4, 5]) {
    it(`200 games at ${players} players all finish and replay identically`, () => {
      const records = [...simulate(game, { plugin, games: 200, players, seed: `caravane-${players}` })];
      expect(records).toHaveLength(200);
      for (const r of records) expect(r.actions.at(-1)!.name).toBe('terminer');
      for (const r of records.slice(0, 20)) {
        let steps = 0;
        for (const st of replaySteps(game, r)) {
          expect(st.legalActions[st.player]).toContainEqual(st.action);
          steps++;
        }
        expect(steps).toBe(r.actions.length);
        const end = deterministic(() => replay(game, { playerCount: players, seed: r.seed }, r.actions));
        expect(end.result).toEqual(r.result);
      }
    }, 120_000);
  }
});
