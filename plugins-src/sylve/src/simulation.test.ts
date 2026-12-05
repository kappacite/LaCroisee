import { describe, expect, it } from 'vitest';
import { randomBot, replaySteps, simulate, type Bot } from '@webgames/sdk/simulate';
import { deterministic, replay, type GameDefinition } from '@webgames/sdk';
import rules, { type State } from './rules.ts';

const game = rules as unknown as GameDefinition<unknown, unknown>;
const plugin = { id: 'sylve', version: '1.0.0' };

/** Aléatoire, mais éveille dès qu'il peut, et recrute tant qu'il lui manque des Gardiens. */
const bot: Bot = (a) => {
  const s = a.state as State;
  const pick = (name: string) => a.legal.filter((l) => l.name === name);
  const ev = pick('eveiller'), rec = s.t.p[a.player]!.gardiens.length < 3 ? pick('recruter') : [];
  return ev.length ? a.random.pick(ev) : rec.length ? a.random.pick(rec) : randomBot(a);
};

describe('sylve simulation', () => {
  for (const players of [2, 3, 4, 5]) {
    it(`100 parties à ${players} joueurs se terminent et se rejouent à l’identique`, () => {
      const records = [...simulate(game, { plugin, games: 100, players, seed: `sylve-${players}`, bot, maxSteps: 4000 })];
      expect(records).toHaveLength(100);
      for (const r of records) expect(r.result.winners.length).toBeGreaterThan(0);
      for (const r of records.slice(0, 10)) {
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
