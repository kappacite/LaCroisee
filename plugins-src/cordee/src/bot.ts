import type { ActionIntent, PlayerId, Random } from '@webgames/sdk';
import type { Bot } from '@webgames/sdk/simulate';
import { checkPlacement, hasMod, place } from './core.ts';
import type { Card, Placed, Round, Scenario } from './core.ts';
import { scenarioById } from './scenarios.ts';
import { solve } from './solver.ts';
import type { View } from './rules.ts';

export interface FairMove { card: number; palier: number; score: number }

const key = (c: Card): string => `${c.v}${c.c}`;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/**
 * Bot équitable : ne lit que la vue. Monte Carlo sur les cartes non vues (y compris ses propres cartes posées face cachée, que la vue ne montre pas), les mêmes `samples` mondes pour chaque coup.
 * `score` = part des mondes où le solveur trouve encore une victoire après le coup.
 */
export function fairMove(view: View, sc: Scenario, players: PlayerId[], me: PlayerId, random: Random, samples: number): FairMove {
  // Squelette public : cartes cachées remplacées par un jeton (checkPlacement ne lit que joueur/rang/effectifs).
  const token: Card = { v: 0, c: 'noir' };
  const board: Placed[][] = view.board.map((pal) =>
    pal.map((x) => ({ card: x.card ?? token, player: x.player, rank: x.rank, faceUp: x.card !== null })),
  );
  const base: Round = {
    scenario: sc.id, players: [...players], hands: {}, board, placed: view.placed, turn: view.turn,
    hintsUsed: 0, budget: 0, shown: {}, revealed: 0, evaluation: null,
  };
  for (const p of players) base.hands[p] = p === me ? clone(view.hand) : [];
  const legal: Array<{ card: number; palier: number }> = [];
  const seen = new Set<string>();
  view.hand.forEach((c, card) => {
    if (seen.has(key(c))) return;
    seen.add(key(c));
    for (let palier = 0; palier < board.length; palier++) if (checkPlacement(base, sc, me, card, palier, false) === null) legal.push({ card, palier });
  });
  if (legal.length === 0) throw new RangeError('fairMove: aucun coup légal');

  // Cartes non vues.
  const known = new Set<string>(view.hand.map(key));
  for (const pal of view.board) for (const x of pal) if (x.card) known.add(key(x.card));
  const pool: Card[] = [];
  for (let v = 1; v <= 12; v++) for (const c of ['noir', 'blanc'] as const) if (!known.has(key({ v, c }))) pool.push({ v, c });

  const worlds: Round[] = [];
  for (let s = 0; s < samples; s++) {
    const mix = random.shuffle(pool);
    let k = 0;
    const w: Round = clone(base);
    for (const p of players) if (p !== me) w.hands[p] = Array.from({ length: view.handCounts[p] ?? 0 }, () => mix[k++] as Card);
    w.board = board.map((pal) => pal.map((x) => ({ ...x, card: x.faceUp ? x.card : (mix[k++] as Card) })));
    for (const p of players) w.shown[p] = null;
    worlds.push(w);
  }

  const tally: Array<{ card: number; palier: number; wins: number }> = [];
  for (const m of legal) {
    let wins = 0;
    for (const w of worlds) {
      const r = clone(w);
      place(r, sc, me, m.card, m.palier, false);
      if (solve(r, sc) !== null) wins++;
    }
    tally.push({ ...m, wins });
  }
  const best = Math.max(...tally.map((t) => t.wins));
  // Départage : quasi-égalités (à 1/samples près) tranchées par une heuristique de position, le hasard en dernier.
  const n = board.length;
  const empties = board.filter((p) => p.length === 0).length;
  const mustFill = empties >= 12 - view.placed;
  const desc = hasMod(sc, 'descente');
  const cost = (t: { card: number; palier: number }): number => {
    const c = view.hand[t.card] as Card;
    const pos = (c.v - 1) * 2 + (c.c === 'blanc' ? 1 : 0); // rang de la carte parmi les 24
    const target = Math.floor((pos / 24) * n);
    return Math.abs(t.palier - (desc ? n - 1 - target : target)) + (mustFill && board[t.palier]!.length > 0 ? 100 : 0);
  };
  const near = tally.filter((t) => t.wins >= best - 1);
  const lowest = Math.min(...near.map(cost));
  const pick = random.pick(near.filter((t) => cost(t) === lowest));
  return { card: pick.card, palier: pick.palier, score: samples > 0 ? pick.wins / samples : 0 };
}

const numeric = (a: string, b: string): number => Number(a) - Number(b);

/** Adaptateur sdk : ne lit que `view`, `player`, `legal`, `random` (jamais `state`). */
export const fairBot: Bot = ({ view, player, legal, random }): ActionIntent => {
  const v = view as View;
  if (v.phase === 'choix') {
    // Abandon quand le budget d'indices est au plafond (7) : évite de s'acharner sur un scénario trop dur.
    if (v.last !== null && !v.lastWin && scenarioById(v.last)?.mods.some((m) => m.k === 'silence')) return { name: 'terminer', payload: {} }; // silence perdu : le budget ne monte plus
    const next = v.budget < 7 ? v.unlocked.find((id) => !v.won.includes(id)) : undefined;
    return next ? { name: 'choisir', payload: { scenario: next } } : { name: 'terminer', payload: {} };
  }
  if (v.phase !== 'pose') return legal[0] as ActionIntent; // bivouac : carte 0 ; révélation : suivant puis continuer
  const sc = scenarioById(v.scenario as string) as Scenario;
  const players = Object.keys(v.handCounts).sort(numeric);
  const m = fairMove(v, sc, players, player, random, 4);
  return { name: 'poser', payload: { card: m.card, palier: m.palier, faceUp: false } };
};
