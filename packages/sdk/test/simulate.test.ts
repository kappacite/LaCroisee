import { describe, expect, it } from 'vitest';
import { defineGame, replay, z, type ActionIntent } from '../src/index.js';
import { randomBot, replaySteps, simulate, SimulationError, type Bot } from '../src/simulate.js';
import ttt from './fixtures/tictactoe/src/rules.js';

const plugin = { id: 'ttt', version: '1.0.0' };
const opts = { plugin, players: 2, seed: 's' };
const codeOf = (fn: () => unknown): unknown => {
  try { fn(); } catch (e) { return e instanceof SimulationError ? e.code : e; }
  return undefined;
};
const mini = (extra: object) => defineGame({
  setup: () => ({ n: 0 }),
  actions: { tick: { schema: z.object({}), apply(s: { n: number }) { s.n++; } } },
  playerView: (s) => s,
  ...extra,
}) as never;

describe('simulate', () => {
  it('1000 games all finish and replay to the same result', () => {
    let n = 0;
    for (const rec of simulate(ttt as never, { ...opts, games: 1000 })) {
      expect(rec.source).toBe('simulated');
      expect(rec.players).toEqual(['0', '1']);
      expect(rec.result).toBeDefined();
      const m = replay(ttt, { playerCount: 2, seed: `s:${n}` }, rec.actions);
      expect(m.result).toEqual(rec.result);
      n++;
    }
    expect(n).toBe(1000);
  });

  it('same seed gives identical records', () => {
    const run = () => [...simulate(ttt as never, { ...opts, games: 20 })];
    expect(JSON.stringify(run())).toBe(JSON.stringify(run()));
  });

  it('every recorded action is legal at its step', () => {
    for (const rec of simulate(ttt as never, { ...opts, games: 20 })) {
      for (const st of replaySteps(ttt as never, rec)) {
        expect(st.legalActions[st.player]).toContainEqual(st.action);
        expect(Object.keys(st.views)).toEqual(['0', '1']);
      }
    }
  });

  it('bots mutating state/view/legal cannot corrupt the game', () => {
    const evil: Bot = (a) => {
      const st = a.state as { cells: unknown[] };
      const vw = a.view as { cells: unknown[] };
      st.cells.fill('0');
      vw.cells.fill('1');
      const pick = randomBot(a);
      a.legal.length = 0;
      return pick;
    };
    const clean = [...simulate(ttt as never, { ...opts, games: 30 })];
    const dirty = [...simulate(ttt as never, { ...opts, games: 30, bot: evil })];
    expect(JSON.stringify(dirty)).toBe(JSON.stringify(clean));
    dirty.forEach((rec, n) => {
      const m = replay(ttt, { playerCount: 2, seed: `s:${n}` }, rec.actions);
      expect(m.result).toEqual(rec.result);
    });
  });

  it('errors', () => {
    expect(codeOf(() => [...simulate(mini({}), { ...opts, games: 1 })])).toBe('NO_LEGAL_ACTIONS_FN');
    expect(codeOf(() => simulate(mini({}), { ...opts, games: 0 }).next())).toBe('NO_LEGAL_ACTIONS_FN');
    expect(codeOf(() => [...simulate(mini({ legalActions: () => [] }), { ...opts, games: 1 })])).toBe('STALLED');
    const endless = mini({ legalActions: () => [{ name: 'tick', payload: {} }] });
    expect(codeOf(() => [...simulate(endless, { ...opts, games: 1, maxSteps: 50 })])).toBe('MAX_STEPS');
    const bad: Bot = () => ({ name: 'place', payload: { cell: 99 } } as ActionIntent);
    expect(codeOf(() => [...simulate(ttt as never, { ...opts, games: 1, bot: bad })])).toBe('ILLEGAL_BOT_ACTION');
  });
});
