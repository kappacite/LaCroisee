import { describe, expect, it } from 'vitest';
import { createRandom, seedToRngState, type GameDefinition, type Random } from '@webgames/sdk';
import { simulate } from '@webgames/sdk/simulate';
import rules, { roundView, type State } from './rules.ts';
import { checkPlacement, newRound, type Round } from './core.ts';
import { scenarioById } from './scenarios.ts';
import { fairBot, fairMove } from './bot.ts';

const rng = (seed: string): Random => createRandom(seedToRngState(seed)).random;
const sc = (id: string) => scenarioById(id)!;
const stateOf = (r: Round): State => ({ phase: 'pose', won: [], last: null, lastWin: false, budget: 4, round: r, ended: false, players: r.players });

describe('fairMove', () => {
  it('renvoie un coup légal', () => {
    const r = newRound(sc('3-2'), ['0', '1', '2'], 4, rng('legal'));
    const m = fairMove(roundView(stateOf(r), '0'), sc('3-2'), r.players, '0', rng('m'), 3);
    expect(checkPlacement(r, sc('3-2'), '0', m.card, m.palier, false)).toBeNull();
  });

  it('ne dépend pas des cartes cachées', () => {
    const a = newRound(sc('1-3'), ['0', '1', '2'], 4, rng('hidden'));
    const b: Round = JSON.parse(JSON.stringify(a));
    [b.hands['1'], b.hands['2']] = [a.hands['2']!, a.hands['1']!]; // mains adverses échangées, même vue pour '0'
    const va = roundView(stateOf(a), '0');
    expect(roundView(stateOf(b), '0')).toEqual(va);
    expect(fairMove(roundView(stateOf(b), '0'), sc('1-3'), a.players, '0', rng('x'), 4)).toEqual(
      fairMove(va, sc('1-3'), a.players, '0', rng('x'), 4),
    );
  });

  it('le bot gagne 1-1 au moins 2 fois sur 20 donnes à 2 joueurs', () => {
    let wins = 0;
    for (let i = 0; i < 20; i++) {
      const r = newRound(sc('1-1'), ['0', '1'], 4, rng(`w${i}`));
      const random = rng(`b${i}`);
      while (r.placed < 12) {
        const p = r.turn ?? '0';
        const m = fairMove(roundView(stateOf(r), p), sc('1-1'), r.players, p, random, 8);
        expect(checkPlacement(r, sc('1-1'), p, m.card, m.palier, false)).toBeNull();
        place(r, p, m);
      }
      if (r.evaluation?.win) { if (++wins >= 2) break; }
    }
    expect(wins).toBeGreaterThanOrEqual(2);
  }, 60_000);
});

import { place as corePlace } from './core.ts';
function place(r: Round, p: string, m: { card: number; palier: number }): void {
  corePlace(r, scenarioById(r.scenario)!, p, m.card, m.palier, false);
}

describe('fairBot', () => {
  it('simulate(fairBot) termine une campagne courte (maxSteps 2000)', () => {
    const [rec] = [...simulate(rules as unknown as GameDefinition<unknown, unknown>, {
      plugin: { id: 'cordee', version: '0.1.0' }, games: 1, players: 2, seed: 'bot-camp', bot: fairBot, maxSteps: 2000,
    })];
    expect(rec?.result).toBeDefined();
  }, 120_000);
});
