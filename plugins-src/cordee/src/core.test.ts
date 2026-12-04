import { describe, expect, it } from 'vitest';
import { createRandom, seedToRngState } from '@webgames/sdk';
import { SCENARIOS } from './scenarios.ts';
import { checkPlacement, constraintLabel, evaluate, fogged, hasMod, newRound, palierCount, place } from './core.ts';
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

describe('manche', () => {
  const rnd = () => createRandom(seedToRngState('x')).random;
  const fresh = (players: string[], mods: Mod[] = [], cons: Constraint[][] = [], budget = 4) => {
    const s = sc(cons, mods);
    return { s, r: newRound(s, players, budget, rnd()) };
  };
  it.each([[2, 6], [3, 4], [4, 3]])('donne 12 cartes réparties, 24 uniques (%i joueurs)', (n, each) => {
    const pl = ['0', '1', '2', '3'].slice(0, n);
    const { r } = fresh(pl, [{ k: 'rocher', palier: 2 }]);
    for (const p of pl) expect(r.hands[p]).toHaveLength(each);
    const h = r.hands['0']!;
    expect(h).toEqual([...h].sort((a, b) => a.v - b.v || (a.c === 'noir' ? -1 : 1)));
    const all = [...pl.flatMap((p) => r.hands[p]!), ...r.board.flat().map((x) => x.card)];
    expect(new Set(all.map((c) => `${c.v}${c.c}`)).size).toBe(13);
    expect(JSON.parse(JSON.stringify(r))).toEqual(r);
  });
  it('rocher : carte hors main face visible, rank 0', () => {
    const { r } = fresh(['0', '1'], [{ k: 'rocher', palier: 2 }]);
    expect(r.board[2]).toEqual([{ card: expect.any(Object), player: null, rank: 0, faceUp: true }]);
    expect(r.placed).toBe(0);
  });
  it('premier joueur libre puis horaire', () => {
    const { s, r } = fresh(['0', '1', '2']);
    expect(checkPlacement(r, s, '2', 0, 0, false)).toBeNull();
    place(r, s, '2', 0, 0, false);
    expect(r.turn).toBe('0');
    expect(r.hands['2']).toHaveLength(3);
  });
  it('vent : antihoraire dès la première pose', () => {
    const { s, r } = fresh(['0', '1', '2'], [{ k: 'vent' }]);
    place(r, s, '0', 0, 0, false);
    expect(r.turn).toBe('2');
    const t = fresh(['0', '1', '2'], [{ k: 'vent' }]);
    place(t.r, t.s, '2', 0, 0, false);
    expect(t.r.turn).toBe('1');
  });
  it('refuse hors tour, carte ou palier inconnus', () => {
    const { s, r } = fresh(['0', '1']);
    place(r, s, '0', 0, 0, false);
    expect(checkPlacement(r, s, '0', 0, 0, false)).toMatch(/tour/);
    expect(checkPlacement(r, s, '1', 9, 0, false)).toMatch(/Carte/);
    expect(checkPlacement(r, s, '1', 0, 6, false)).toMatch(/Palier/);
  });
  it('refus : countMax dépassé, count dépassé', () => {
    const { s, r } = fresh(['0', '1'], [], [[{ k: 'countMax', n: 1 }], [{ k: 'count', n: 1 }], [], [], [], []]);
    place(r, s, '0', 0, 0, false);
    expect(checkPlacement(r, s, '1', 0, 0, false)).toMatch(/au plus 1 carte/);
    place(r, s, '1', 0, 1, false);
    expect(checkPlacement(r, s, '0', 0, 1, false)).toMatch(/exactement 1 carte/);
  });
  it('refus : trop de paliers vides', () => {
    const { s, r } = fresh(['0', '1']);
    for (let i = 0; i < 6; i++) place(r, s, r.turn ?? '0', 0, 0, false);
    // 6 posées, 6 restantes, 5 paliers vides : poser sur P1 laisse 5 vides <= 5 ok
    expect(checkPlacement(r, s, r.turn!, 0, 0, false)).toBeNull();
    place(r, s, r.turn!, 0, 0, false); // 7 posées, 5 restantes, 5 vides
    expect(checkPlacement(r, s, r.turn!, 0, 0, false)).toMatch(/vides/);
    expect(checkPlacement(r, s, r.turn!, 0, 1, false)).toBeNull();
  });
  it('refus : order k doit aller sur son palier', () => {
    const { s, r } = fresh(['0', '1'], [], [[], [], [{ k: 'order', rank: 2 }], [], [], []]);
    place(r, s, '0', 0, 0, false);
    expect(checkPlacement(r, s, '1', 0, 0, false)).toMatch(/P3/);
    expect(checkPlacement(r, s, '1', 0, 2, false)).toBeNull();
  });
  it('refus : onePlayer pris par un autre', () => {
    const { s, r } = fresh(['0', '1'], [], [[{ k: 'onePlayer' }], [], [], [], [], []]);
    place(r, s, '0', 0, 0, false);
    expect(checkPlacement(r, s, '1', 0, 0, false)).toMatch(/même joueur/);
    expect(checkPlacement(r, s, '1', 0, 1, false)).toBeNull();
  });
  it('refus : indice sans budget (silence = 0)', () => {
    const { s, r } = fresh(['0', '1'], [{ k: 'silence' }], [], 0);
    expect(checkPlacement(r, s, '0', 0, 0, true)).toMatch(/indice/);
    const t = fresh(['0', '1'], [], [], 1);
    place(t.r, t.s, '0', 0, 0, true);
    expect(t.r.hintsUsed).toBe(1);
    expect(checkPlacement(t.r, t.s, '1', 0, 1, true)).toMatch(/indice/);
  });
  it('brouillard : aucun refus ni fuite par une contrainte cachée', () => {
    const cons: Constraint[][] = [[{ k: 'countMax', n: 1 }, { k: 'order', rank: 2 }, { k: 'onePlayer' }], [], [], [], [], []];
    const { s, r } = fresh(['0', '1'], [{ k: 'brouillard', palier: 0 }], cons);
    place(r, s, '0', 0, 0, false);
    expect(checkPlacement(r, s, '1', 0, 0, false)).toBeNull(); // countMax/onePlayer ignorés
    expect(checkPlacement(r, s, '1', 0, 1, false)).toBeNull(); // order 2 caché : pas de refus
    for (let i = 0; i < 5; i++) place(r, s, r.turn!, 0, 0, false);
    expect(fogged(r, s, 0)).toBe(false);
    expect(checkPlacement(r, s, r.turn!, 0, 0, false)).toMatch(/au plus 1 carte/);
  });
  it('12e pose : evaluation remplie, turn null', () => {
    const { s, r } = fresh(['0', '1']);
    for (let i = 0; i < 12; i++) place(r, s, r.turn ?? '0', 0, Math.min(5, Math.floor(i / 2)), false);
    expect(r.turn).toBeNull();
    expect(r.evaluation).not.toBeNull();
    expect(checkPlacement(r, s, '0', 0, 0, false)).toMatch(/terminée/);
  });
  const anyOk = (r: ReturnType<typeof newRound>, s: Scenario, p: string): boolean =>
    r.board.some((_, q) => checkPlacement(r, s, p, 0, q, false) === null);
  it('jamais de blocage : order 5 et countMax 1 sur le même palier', () => {
    const cons: Constraint[][] = [[{ k: 'countMax', n: 1 }, { k: 'order', rank: 5 }], [], [], [], [], []];
    const { s, r } = fresh(['0', '1']);
    const s2 = { ...s, constraints: cons };
    place(r, s2, '0', 0, 0, false); // rang 1 sur P1
    for (let i = 0; i < 3; i++) place(r, s2, r.turn!, 0, 1 + i, false); // rangs 2..4
    expect(r.placed).toBe(4);
    expect(anyOk(r, s2, r.turn!)).toBe(true);
  });
  it('éboulement (5 paliers) et rocher + paliers vides', () => {
    const e = fresh(['0', '1'], [{ k: 'eboulement' }]);
    expect(e.r.board).toHaveLength(5);
    for (let i = 0; i < 12; i++) {
      expect(anyOk(e.r, e.s, e.r.turn ?? '0')).toBe(true);
      const t = e.r.turn ?? '0';
      const q = e.r.board.findIndex((_, k) => checkPlacement(e.r, e.s, t, 0, k, false) === null);
      place(e.r, e.s, t, 0, q, false);
    }
    // rocher sur P1 : 5 paliers vides, 7 cartes restantes après 5 posées sur P1 => refus de P1 dès 6 vides impossibles
    const { s, r } = fresh(['0', '1'], [{ k: 'rocher', palier: 0 }]);
    for (let i = 0; i < 6; i++) place(r, s, r.turn ?? '0', 0, 0, false);
    expect(checkPlacement(r, s, r.turn!, 0, 0, false)).toBeNull(); // 5 vides, 5 restantes après
    place(r, s, r.turn!, 0, 0, false);
    expect(checkPlacement(r, s, r.turn!, 0, 0, false)).toMatch(/vides/);
  });
  it('propriété : toujours au moins une pose acceptée, tous scénarios', () => {
    const random = rnd();
    for (const base of SCENARIOS) {
      for (const n of [2, 3, 4]) {
        const pl = ['0', '1', '2', '3'].slice(0, n);
        for (let g = 0; g < 20; g++) {
          const r = newRound(base, pl, 4, random);
          while (r.placed < 12) {
            const p = r.turn ?? random.pick(pl);
            const ok: Array<[number, number]> = [];
            r.hands[p]!.forEach((_, c) => r.board.forEach((__, q) => { if (checkPlacement(r, base, p, c, q, false) === null) ok.push([c, q]); }));
            expect(ok.length, `${base.id} n=${n} rang ${r.placed + 1}`).toBeGreaterThan(0);
            const [c, q] = random.pick(ok);
            place(r, base, p, c, q, false);
          }
        }
      }
    }
  });
});
