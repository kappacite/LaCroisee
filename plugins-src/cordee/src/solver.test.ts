import { describe, expect, it } from 'vitest';
import { createRandom, seedToRngState, type Random } from '@webgames/sdk';
import { SCENARIOS } from './scenarios.ts';
import { checkPlacement, evaluate, newRound, place } from './core.ts';
import type { Card, Constraint, Mod, Round, Scenario } from './core.ts';
import { solve, type Move } from './solver.ts';

const rng = (seed: string): Random => createRandom(seedToRngState(seed)).random;
const sc = (constraints: Constraint[][], mods: Mod[] = []): Scenario => ({
  id: 't', mountain: 1, level: 1,
  constraints: constraints.length ? constraints : Array.from({ length: 6 }, () => []),
  mods,
});
const clone = (r: Round): Round => JSON.parse(JSON.stringify(r)) as Round;
const idx = (r: Round, p: string, c: Card): number => r.hands[p]!.findIndex((x) => x.v === c.v && x.c === c.c);

/** Rejoue les coups sur une copie : chacun doit être accepté, et la manche gagnée. */
function replayWins(r0: Round, s: Scenario, moves: Move[]): void {
  const r = clone(r0);
  for (const m of moves) {
    const i = idx(r, m.player, m.card);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(checkPlacement(r, s, m.player, i, m.palier, false)).toBeNull();
    place(r, s, m.player, i, m.palier, false);
  }
  expect(r.placed).toBe(12);
  expect(r.evaluation?.win).toBe(true);
}

/** Référence : DFS sur tous les coups possibles (joueur courant × carte × palier). */
function brute(r: Round, s: Scenario): boolean {
  if (r.placed >= 12) return evaluate(r.board, s, r.players).win;
  const who = r.turn === null ? r.players : [r.turn];
  for (const p of who) {
    for (let c = 0; c < r.hands[p]!.length; c++) {
      for (let q = 0; q < r.board.length; q++) {
        const n = clone(r);
        place(n, s, p, c, q, false);
        if (brute(n, s)) return true;
      }
    }
  }
  return false;
}

const randomMove = (r: Round, random: Random): void => {
  const s = SCENARIOS.find((x) => x.id === r.scenario)!;
  const p = r.turn ?? r.players[0]!;
  place(r, s, p, random.int(r.hands[p]!.length), random.int(r.board.length), false);
};

describe('solveur', () => {
  it('trouve une solution sans contrainte et elle gagne', () => {
    const s = sc([]);
    const r = newRound(s, ['0', '1', '2'], 4, rng('a'));
    const before = JSON.stringify(r);
    const m = solve(r, s);
    expect(JSON.stringify(r)).toBe(before);
    expect(m).not.toBeNull();
    expect(m).toHaveLength(12);
    replayWins(r, s, m!);
  });

  it('null quand impossible', () => {
    const s = sc([[{ k: 'sum', min: 1, max: 2 }], [], [], [], [], []]);
    const r = newRound(s, ['0', '1'], 4, rng('b'));
    // retire 1 et 2 des mains : remplacés par des 13 fictifs
    for (const p of r.players) r.hands[p] = r.hands[p]!.map((c) => (c.v <= 2 ? { v: 13, c: c.c } : c));
    expect(solve(r, s)).toBeNull();
  });

  it('respecte order 1 en choisissant le premier joueur', () => {
    // P1 = exactement la plus basse carte, posée en 1re : seul son détenteur peut commencer.
    const s = sc([[{ k: 'count', n: 1 }, { k: 'order', rank: 1 }, { k: 'holdsMin' }], [], [], [], [], []]);
    for (let seed = 0; seed < 20; seed++) {
      const r = newRound(s, ['0', '1', '2'], 4, rng(`o${seed}`));
      const low = Math.min(...r.players.flatMap((p) => r.hands[p]!.map((c) => c.v)));
      const holders = r.players.filter((p) => r.hands[p]!.some((c) => c.v === low));
      const m = solve(r, s);
      expect(m).not.toBeNull();
      expect(holders).toContain(m![0]!.player);
      expect(m![0]!).toMatchObject({ palier: 0, card: { v: low } });
      replayWins(r, s, m!);
    }
  });

  it('closest et holdsMax', () => {
    const s = sc([[], [], [{ k: 'closest', v: 9 }], [], [], [{ k: 'holdsMax' }]]);
    let found = 0;
    for (let seed = 0; seed < 20; seed++) {
      const r = newRound(s, ['0', '1'], 4, rng(`c${seed}`));
      const m = solve(r, s);
      if (m) { found++; replayWins(r, s, m); }
    }
    expect(found).toBeGreaterThan(10);
  });

  it('partiellement joué : complète à partir de l état', () => {
    const s = SCENARIOS.find((x) => x.id === '7-2')!;
    const r = newRound(s, ['0', '1', '2'], 4, rng('p'));
    const full = solve(r, s)!;
    expect(full).not.toBeNull();
    const half = clone(r);
    for (const mv of full.slice(0, 5)) place(half, s, mv.player, idx(half, mv.player, mv.card), mv.palier, false);
    const rest = solve(half, s);
    expect(rest).toHaveLength(7);
    expect(rest![0]!.player).toBe(half.turn);
    replayWins(half, s, rest!);
  });

  it('toute solution rejouée gagne (200 donnes, 6 scénarios variés)', () => {
    const ids = ['4-4', '6-2', '7-4', '9-4', '10-4', '12-4'];
    let wins = 0;
    for (let k = 0; k < 200; k++) {
      const s = SCENARIOS.find((x) => x.id === ids[k % ids.length])!;
      const pl = ['0', '1', '2', '3'].slice(0, 2 + (k % 3));
      const r = newRound(s, pl, 4, rng(`v${k}`));
      const m = solve(r, s);
      if (m) { wins++; replayWins(r, s, m); }
    }
    expect(wins).toBeGreaterThan(0);
  }, 60_000);

  it('identique à la force brute sur des fins de manche (2 joueurs)', () => {
    const random = rng('brute');
    let yes = 0, no = 0;
    for (let k = 0; k < 300; k++) {
      const s = SCENARIOS[k % SCENARIOS.length]!;
      const r = newRound(s, ['0', '1'], 4, random);
      const remaining = 1 + random.int(4);
      const sol = random.int(3) > 0 ? solve(r, s) : null;
      // préfixe d'une solution (souvent gagnable), parfois dévié d'un coup aléatoire
      while (12 - r.placed > remaining) {
        const mv = sol?.[r.placed];
        if (mv && random.int(8) > 0) place(r, s, mv.player, idx(r, mv.player, mv.card), mv.palier, false);
        else randomMove(r, random);
      }
      const expected = brute(r, s);
      const got = solve(r, s);
      expect(got !== null, `${s.id} ${JSON.stringify(r)}`).toBe(expected);
      if (got) replayWins(r, s, got);
      if (expected) yes++; else no++;
    }
    expect(yes).toBeGreaterThan(30);
    expect(no).toBeGreaterThan(30);
  }, 180_000);

  it('rapide : 50 donnes de 12-4 (difficile mais faisable) à 4 joueurs en moins de 5 s', () => {
    const s = SCENARIOS.find((x) => x.id === '12-4')!;
    const t = Date.now();
    let wins = 0;
    for (let k = 0; k < 50; k++) if (solve(newRound(s, ['0', '1', '2', '3'], 4, rng(`f${k}`)), s)) wins++;
    expect(Date.now() - t).toBeLessThan(5000);
    expect(wins).toBeGreaterThan(5);
    expect(wins).toBeLessThan(45);
  });
});
