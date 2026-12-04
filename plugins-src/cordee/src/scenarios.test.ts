import { describe, expect, it } from 'vitest';
import { createRandom, seedToRngState } from '@webgames/sdk';
import { newRound, palierCount } from './core.ts';
import { solve } from './solver.ts';
import { MOUNTAINS, SCENARIOS, modLabel, scenarioById } from './scenarios.ts';

describe('scenarios', () => {
  it('48 scénarios, ids uniques dans l ordre', () => {
    expect(MOUNTAINS).toHaveLength(12);
    expect(SCENARIOS.map((s) => s.id)).toEqual(MOUNTAINS.flatMap((_, m) => [1, 2, 3, 4].map((l) => `${m + 1}-${l}`)));
  });
  it('chaque référence de palier existe', () => {
    for (const sc of SCENARIOS) {
      const n = palierCount(sc);
      expect(sc.constraints.length, sc.id).toBe(n);
      for (const c of sc.constraints.flat()) if (c.k === 'sameCount') expect(c.palier, sc.id).toBeLessThan(n);
      for (const m of sc.mods) if (m.k === 'rocher' || m.k === 'brouillard') expect(m.palier, sc.id).toBeLessThan(n);
    }
  });
  it('order.rank entre 1 et 12, n et v plausibles', () => {
    for (const c of SCENARIOS.flatMap((s) => s.constraints.flat())) {
      if (c.k === 'order') expect(c.rank >= 1 && c.rank <= 12).toBe(true);
      if (c.k === 'maxValue' || c.k === 'minValue' || c.k === 'contains') expect(c.v >= 1 && c.v <= 12).toBe(true);
      if ('n' in c) expect(c.n >= 0 && c.n <= 12).toBe(true);
    }
  });
  it('1-4 correspond à la spec', () => {
    expect(scenarioById('1-4')).toEqual({ id: '1-4', mountain: 1, level: 4, mods: [{ k: 'arete' }],
      constraints: [[], [{ k: 'colorMax', color: 'blanc', n: 1 }], [], [{ k: 'closest', v: 12 }], [], [{ k: 'count', n: 2 }]] });
  });
  it('chaque scénario est gagnable', () => {
    for (const sc of SCENARIOS) {
      for (const n of [2, 3, 4]) {
        const players = ['0', '1', '2', '3'].slice(0, n);
        let won = false;
        for (let i = 0; i < 20 && !won; i++) won = solve(newRound(sc, players, 4, createRandom(seedToRngState(`g:${sc.id}:${n}:${i}`)).random), sc) !== null;
        expect(won, `${sc.id} à ${n}`).toBe(true);
      }
    }
  }, 15_000);
  it('modLabel', () => {
    expect(modLabel({ k: 'rocher', palier: 1 })).toBe('Rocher : une carte posée d\'avance sur P2');
  });
});
