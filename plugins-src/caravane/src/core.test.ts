import { describe, expect, it } from 'vitest';
import { createRandom, seedToRngState } from '@webgames/sdk';
import { cardName, deal, deck, playFromPiles, playable, sameCard, trickWinner, visible } from './core.ts';
import type { Card, Play, Suit } from './core.ts';

const c = (s: Suit, v: number): Card => ({ s, v });
const p = (...cs: [Suit, number][]): Play[] => cs.map(([s, v], i) => ({ seat: String(i), card: c(s, v) }));
const rnd = (seed: string) => createRandom(seedToRngState(seed)).random;
const ids = (n: number) => Array.from({ length: n }, (_, i) => String(i));
const isChef = (hand: Card[] | undefined) => !!hand?.some((x) => sameCard(x, c('etoile', 4)));

describe('caravane core', () => {
  it('deck : 40 cartes uniques, 4 étoiles', () => {
    const d = deck();
    expect(d).toHaveLength(40);
    expect(new Set(d.map(cardName)).size).toBe(40);
    expect(d.filter((x) => x.s === 'etoile')).toHaveLength(4);
    expect(cardName(c('the', 3))).toBe('Thé 3');
    expect(cardName(c('etoile', 4))).toBe('Étoile 4');
  });

  it.each([
    [2, [13, 13], 7, 13],
    [3, [14, 13, 13], 0, 13],
    [4, [10, 10, 10, 10], 0, 10],
    [5, [8, 8, 8, 8, 8], 0, 8],
  ])('%i joueurs : mains, piles, plis', (n, tailles, nbPiles, plis) => {
    const players = ids(n);
    const d = deal(players, rnd('s' + n));
    expect(d.seats).toHaveLength(n === 2 ? 3 : n);
    expect(d.seats.includes('fantome')).toBe(n === 2);
    expect(Object.keys(d.hands).sort()).toEqual(players);
    expect(d.piles).toHaveLength(nbPiles);
    expect(d.tricks).toBe(plis);
    const humains = d.seats.filter((s) => s !== 'fantome');
    // premier servi (siège de départ) = 14 à 3 j ; les tailles sont dans l'ordre de service
    expect(humains.map((s) => d.hands[s]!.length).sort((a, b) => b - a)).toEqual(tailles);
    const all = [
      ...Object.values(d.hands).flat(),
      ...d.piles.flatMap((x) => [x.top, x.under]),
    ];
    expect(all).toHaveLength(40);
    expect(new Set(all.map((x) => cardName(x!))).size).toBe(40);
    expect(players).toContain(d.chef);
    if (n > 2) expect(isChef(d.hands[d.chef])).toBe(true);
  });

  it('chef = détenteur de l Étoile 4 ; à 2 j si le fantôme l a, un humain', () => {
    let viaFantome = 0;
    let viaMain = 0;
    for (let i = 0; i < 60; i++) {
      const d = deal(ids(2), rnd('chef' + i));
      const inPiles = d.piles.some((x) => [x.top, x.under].some((k) => k && sameCard(k, c('etoile', 4))));
      if (inPiles) viaFantome++;
      else {
        viaMain++;
        expect(isChef(d.hands[d.chef])).toBe(true);
      }
      expect(['0', '1']).toContain(d.chef);
    }
    expect(viaFantome).toBeGreaterThan(0);
    expect(viaMain).toBeGreaterThan(0);
  });

  it('playable : fournir obligatoire, sinon tout', () => {
    expect(playable([c('indigo', 2), c('sel', 4)], 'indigo')).toEqual([c('indigo', 2)]);
    expect(playable([c('sel', 4), c('etoile', 1)], 'indigo')).toHaveLength(2);
    expect(playable([c('etoile', 1), c('sel', 4)], 'etoile')).toEqual([c('etoile', 1)]);
    expect(playable([c('sel', 4)], null)).toHaveLength(1);
  });

  it('trickWinner : étoile la plus forte, sinon plus forte de la couleur demandée ; défausse ne gagne jamais', () => {
    expect(trickWinner(p(['indigo', 6], ['indigo', 9], ['sel', 9]))).toBe(1);
    expect(trickWinner(p(['indigo', 6], ['etoile', 1], ['etoile', 3]))).toBe(2);
  });

  it('playFromPiles retourne la carte cachée', () => {
    const piles = [{ top: c('sel', 1), under: c('the', 2) }, { top: c('sel', 5), under: null }];
    playFromPiles(piles, c('sel', 1));
    expect(piles[0]).toEqual({ top: c('the', 2), under: null });
    playFromPiles(piles, c('sel', 5));
    expect(piles[1]).toEqual({ top: null, under: null });
  });

  it('fantôme : playable(visible(piles), led) ignore les cartes cachées', () => {
    const piles = [{ top: c('sel', 1), under: c('indigo', 9) }, { top: null, under: null }, { top: c('the', 2), under: null }];
    expect(visible(piles)).toEqual([c('sel', 1), c('the', 2)]);
    expect(playable(visible(piles), 'indigo')).toHaveLength(2);
  });
});
