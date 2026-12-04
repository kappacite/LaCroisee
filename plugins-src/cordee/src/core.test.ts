import { describe, expect, it } from 'vitest';
import { evaluate, hasMod, palierCount, constraintLabel } from './core.ts';
import type { Color, Constraint, Mod, Placed, Scenario } from './core.ts';

const P = ['0', '1', '2'];
type C = [number, Color, string?, number?];
let auto = 0;
const b = (...paliers: C[][]): Placed[][] =>
  paliers.map((p) =>
    p.map(([v, c, player, rank]) => ({
      card: { v, c },
      player: player === undefined ? '0' : player === 'rocher' ? null : player,
      rank: player === 'rocher' ? 0 : (rank ?? ++auto),
      faceUp: false,
    })),
  );
const sc = (constraints: Constraint[][], mods: Mod[] = []): Scenario => ({
  id: 't',
  mountain: 1,
  level: 1,
  constraints: constraints.length ? constraints : Array.from({ length: 6 }, () => []),
  mods,
});
const six = (...cs: Array<[number, Color]>) => b(...cs.map((c) => [c]));
const base: Array<[number, Color]> = [[1, 'noir'], [3, 'noir'], [3, 'blanc'], [4, 'noir'], [5, 'noir'], [9, 'noir']];

describe('ordre des paliers', () => {
  it('ordre croissant au sens large, égalité permise', () => {
    expect(evaluate(six(...base), sc([]), P).win).toBe(true);
  });
  it('palier vide = défaite', () => {
    const e = evaluate(b([[1, 'noir']], [[3, 'noir']], [], [[4, 'noir']], [[5, 'noir']], [[9, 'noir']]), sc([]), P);
    expect(e.win).toBe(false);
    expect(e.failures.some((f) => f.palier === 2)).toBe(true);
  });
  it('arete refuse une égalité', () => {
    expect(evaluate(six(...base), sc([], [{ k: 'arete' }]), P).win).toBe(false);
  });
  it('descente inverse l ordre', () => {
    const d = six(...base).reverse();
    expect(evaluate(d, sc([], [{ k: 'descente' }]), P).win).toBe(true);
    expect(evaluate(d, sc([]), P).win).toBe(false);
  });
  it('eboulement : 5 paliers', () => {
    const s = sc([[], [], [], [], []], [{ k: 'eboulement' }]);
    expect(palierCount(s)).toBe(5);
    expect(hasMod(s, 'eboulement')).toBe(true);
    expect(hasMod(s, 'vent')).toBe(false);
    expect(palierCount(sc([]))).toBe(6);
    expect(evaluate(six(...base.slice(0, 5)), s, P).win).toBe(true);
  });
});

// palier cible = index 2 (P3) ; les autres paliers sont des cartes neutres croissantes
const target = (cards: C[], k: Constraint, extra: Partial<{ before: C; mods: Mod[] }> = {}) => {
  const board = b([[1, 'noir']], [[1, 'noir']], cards, [[20, 'noir']], [[21, 'noir']], [[22, 'noir']]);
  const cs: Constraint[][] = [[], [], [k], [], [], []];
  return evaluate(board, sc(cs, extra.mods), P).win;
};
describe.each([
  ['count', { k: 'count', n: 2 }, [[2, 'noir'], [3, 'blanc']], true],
  ['count ko', { k: 'count', n: 3 }, [[2, 'noir'], [3, 'blanc']], false],
  ['countMin', { k: 'countMin', n: 2 }, [[2, 'noir'], [3, 'blanc']], true],
  ['countMax', { k: 'countMax', n: 1 }, [[2, 'noir'], [3, 'blanc']], false],
  ['sum', { k: 'sum', min: 20, max: 30 }, [[12, 'noir'], [7, 'blanc']], false],
  ['sum ok', { k: 'sum', min: 15, max: 30 }, [[12, 'noir'], [7, 'blanc']], true],
  ['color', { k: 'color', color: 'noir' }, [[2, 'noir'], [3, 'blanc']], false],
  ['hasColor', { k: 'hasColor', color: 'blanc' }, [[2, 'noir'], [3, 'blanc']], true],
  ['colorMax', { k: 'colorMax', color: 'blanc', n: 1 }, [[2, 'blanc'], [3, 'blanc']], false],
  ['colorEven', { k: 'colorEven' }, [[2, 'blanc'], [3, 'noir']], true],
  ['colorEven 1 carte', { k: 'colorEven' }, [[2, 'blanc']], false],
  ['parity', { k: 'parity', parity: 'even' }, [[2, 'blanc'], [4, 'noir']], true],
  ['parity ko', { k: 'parity', parity: 'odd' }, [[2, 'blanc'], [3, 'noir']], false],
  ['maxValue', { k: 'maxValue', v: 3 }, [[2, 'blanc'], [4, 'noir']], false],
  ['minValue', { k: 'minValue', v: 2 }, [[2, 'blanc'], [4, 'noir']], true],
  ['contains', { k: 'contains', v: 4 }, [[2, 'blanc'], [4, 'noir']], true],
  ['double', { k: 'double' }, [[5, 'blanc'], [5, 'noir']], true],
  ['double ko', { k: 'double' }, [[5, 'blanc'], [6, 'noir']], false],
  ['sumParity', { k: 'sumParity', parity: 'odd' }, [[5, 'blanc'], [4, 'noir']], true],
] as Array<[string, Constraint, C[], boolean]>)('%s', (_n, k, cards, ok) => {
  it(ok ? 'respectée' : 'violée', () => {
    expect(target(cards, k)).toBe(ok);
  });
});

describe('contraintes relationnelles', () => {
  it('samePrev', () => {
    const mk = (s: number) => b([[1, 'noir']], [[2, 'noir']], [[s, 'noir']], [[20, 'noir']], [[21, 'noir']], [[22, 'noir']]);
    const cs: Constraint[][] = [[], [], [{ k: 'samePrev' }], [], [], []];
    expect(evaluate(mk(2), sc(cs), P).win).toBe(true);
    expect(evaluate(mk(3), sc(cs), P).win).toBe(false);
  });
  it('sameCount', () => {
    const cs: Constraint[][] = [[], [], [{ k: 'sameCount', palier: 0 }], [], [], []];
    const mk = (n: number) =>
      b([[1, 'noir']], [[1, 'noir']], Array.from({ length: n }, () => [1, 'noir'] as C), [[20, 'noir']], [[21, 'noir']], [[22, 'noir']]);
    expect(evaluate(mk(1), sc(cs), P).win).toBe(true);
    expect(evaluate(mk(2), sc(cs), P).win).toBe(false);
  });
  it('closest : égalité de distance acceptée', () => {
    // palier cible somme 8, autre palier 12, v = 10 -> distances 2 et 2
    const board = b([[8, 'noir']], [[12, 'noir']], [[13, 'noir']], [[14, 'noir']], [[15, 'noir']], [[16, 'noir']]);
    const cs = (v: number): Constraint[][] => [[{ k: 'closest', v }], [], [], [], [], []];
    expect(evaluate(board, sc(cs(10)), P).win).toBe(true);
    expect(evaluate(board, sc(cs(12)), P).win).toBe(false);
  });
  it('holdsMax compte le rocher et accepte l égalité de valeur', () => {
    const board = b([[1, 'noir']], [[2, 'noir']], [[3, 'noir']], [[4, 'noir']], [[12, 'noir', 'rocher']], [[12, 'blanc']]);
    const cs = (i: number): Constraint[][] => Array.from({ length: 6 }, (_, j) => (j === i ? [{ k: 'holdsMax' }] : []));
    expect(evaluate(board, sc(cs(5)), P).win).toBe(true);
    expect(evaluate(board, sc(cs(4)), P).win).toBe(true);
    expect(evaluate(board, sc(cs(1)), P).win).toBe(false);
  });
  it('holdsMin', () => {
    const board = b([[1, 'noir']], [[2, 'noir']], [[3, 'noir']], [[4, 'noir']], [[5, 'noir']], [[6, 'noir']]);
    const cs = (i: number): Constraint[][] => Array.from({ length: 6 }, (_, j) => (j === i ? [{ k: 'holdsMin' }] : []));
    expect(evaluate(board, sc(cs(0)), P).win).toBe(true);
    expect(evaluate(board, sc(cs(3)), P).win).toBe(false);
  });
  it('order k : la k-ième carte posée est sur ce palier', () => {
    const board = b([[1, 'noir', '0', 2]], [[2, 'noir', '0', 1]], [[3, 'noir']], [[4, 'noir']], [[5, 'noir']], [[6, 'noir']]);
    const cs = (i: number, rank: number): Constraint[][] => Array.from({ length: 6 }, (_, j) => (j === i ? [{ k: 'order', rank }] : []));
    expect(evaluate(board, sc(cs(1, 1)), P).win).toBe(true);
    expect(evaluate(board, sc(cs(0, 1)), P).win).toBe(false);
  });
  it('everyPlayer / onePlayer ignorent le rocher (player null)', () => {
    const board = b([[1, 'noir', 'rocher'], [2, 'noir', '0'], [3, 'noir', '1'], [4, 'noir', '2']], [[11, 'noir', '1']], [[12, 'noir', '1']], [[12, 'noir']], [[12, 'noir']], [[12, 'noir']]);
    const mk = (i: number, k: Constraint): Constraint[][] => Array.from({ length: 6 }, (_, j) => (j === i ? [k] : []));
    expect(evaluate(board, sc(mk(0, { k: 'everyPlayer' })), P).win).toBe(true);
    expect(evaluate(board, sc(mk(0, { k: 'onePlayer' })), P).win).toBe(false);
    expect(evaluate(board, sc(mk(1, { k: 'onePlayer' })), P).win).toBe(true);
    expect(evaluate(board, sc(mk(1, { k: 'everyPlayer' })), P).win).toBe(false);
    const rocherOnly = b([[1, 'noir', 'rocher'], [2, 'noir', '0']], [[5, 'noir']], [[6, 'noir']], [[7, 'noir']], [[8, 'noir']], [[9, 'noir']]);
    expect(evaluate(rocherOnly, sc(mk(0, { k: 'onePlayer' })), P).win).toBe(true);
  });
});

describe('libellés', () => {
  it('failures portent un libellé lisible', () => {
    const board = b([[1, 'noir']], [[2, 'noir']], [[12, 'noir'], [7, 'blanc']], [[20, 'noir']], [[21, 'noir']], [[22, 'noir']]);
    const cs: Constraint[][] = [[], [], [{ k: 'sum', min: 25, max: 30 }], [], [], []];
    const e = evaluate(board, sc(cs), P);
    expect(e.failures[0]!.label).toMatch(/P3 : somme entre 25 et 30/);
    expect(e.failures[0]!.palier).toBe(2);
  });
  it('constraintLabel', () => {
    expect(constraintLabel({ k: 'sum', min: 20, max: 30 })).toBe('somme entre 20 et 30');
    expect(constraintLabel({ k: 'order', rank: 1 })).toBe('contient la 1re carte posée');
    expect(constraintLabel({ k: 'sameCount', palier: 0 })).toBe('autant de cartes que P1');
  });
});
