import { describe, expect, it } from 'vitest';
import { createRandom, seedToRngState } from '@webgames/sdk';
import { cardName, deal, deck, lanternAllowed, lanternOptions, passTargets, playFromPiles, playable, sameCard, settleTrick, trickWinner, visible } from './core.ts';
import type { Card, Contract, Outcome, Play, Seat, Suit, Table, Trick } from './core.ts';
import type { Mission, Rule, Token } from './missions.ts';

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

// ---- fin de pli ----
const SEATS = ['Malo', 'Anouk', 'Lea'];
// pli remporté par `w` avec la première carte ; les autres cartes jouées par les autres sièges
const tr = (w: Seat, ...cs: [Suit, number][]): Trick => {
  const others = SEATS.filter((x) => x !== w);
  return { leader: w, winner: w, plays: cs.map(([s, v], i) => ({ seat: i === 0 ? w : others[i - 1]!, card: c(s, v) })) };
};
const k = (owner: Seat, s: Suit, v: number, token: Token | null = null): Contract => ({ card: c(s, v), token, owner, doneAt: null });
// joue les plis un par un comme le ferait rules.ts ; s'arrête au premier verdict
function run(tricks: Trick[], contracts: Contract[], rules: Rule[] = [], extra: Partial<Table> = {}): Outcome {
  const t: Table = { seats: SEATS, chef: 'Malo', contracts, tricks: [], totalTricks: 5, souffrant: null, porteur: null, ...extra };
  let out: Outcome = { status: 'continue' };
  for (const x of tricks) {
    t.tricks.push(x);
    out = settleTrick(t, { n: 0, contracts: contracts.length, tokens: [], rules });
    if (out.status !== 'continue') return out;
  }
  return out;
}
const reason = (o: Outcome) => (o.status === 'fail' ? o.reason : o.status);

describe('caravane fin de pli', () => {
  it('livraison : le propriétaire remporte le pli contenant sa carte, peu importe qui l a jouée', () => {
    const ks = [k('Anouk', 'the', 5), k('Malo', 'sel', 2)];
    expect(run([tr('Anouk', ['indigo', 9], ['the', 5])], ks)).toEqual({ status: 'continue' });
    expect(ks[0]!.doneAt).toBe(0);
    expect(run([tr('Anouk', ['indigo', 9], ['the', 5]), tr('Malo', ['sel', 2])], [k('Anouk', 'the', 5), k('Malo', 'sel', 2)]))
      .toEqual({ status: 'win' });
  });

  it('carte de contrat remportée par un autre → échec « Malo a remporté Thé 5, promis à Anouk »', () => {
    expect(reason(run([tr('Malo', ['the', 7], ['the', 5])], [k('Anouk', 'the', 5)]))).toBe('Malo a remporté Thé 5, promis à Anouk.');
  });

  it('cire : 2 livré avant 1 → échec ; 1 et 2 dans le même pli → échec', () => {
    const ks = () => [k('Malo', 'the', 1, '1'), k('Anouk', 'sel', 1, '2')];
    expect(reason(run([tr('Anouk', ['sel', 1])], ks()))).toBe('Le sceau 2 est livré avant le sceau 1.');
    expect(reason(run([tr('Malo', ['the', 9], ['the', 1], ['sel', 1])], [k('Malo', 'the', 1, '1'), k('Malo', 'sel', 1, '2')])))
      .toBe('Les sceaux 1 et 2 sont livrés dans le même pli.');
    expect(run([tr('Malo', ['the', 1]), tr('Anouk', ['sel', 1])], ks())).toEqual({ status: 'win' });
  });

  it('cire : contrat sans sceau livré dans le même pli que le 1 → pas d échec', () => {
    expect(run([tr('Malo', ['the', 9], ['the', 1], ['sel', 1])], [k('Malo', 'the', 1, '1'), k('Malo', 'sel', 1)]))
      .toEqual({ status: 'win' });
    // … mais un sans-sceau avant le 1 → échec dès ce pli
    expect(reason(run([tr('Malo', ['sel', 1]), tr('Malo', ['the', 1])], [k('Malo', 'the', 1, '1'), k('Malo', 'sel', 1)])))
      .toBe('Le sceau 1 ne peut plus être la livraison n°1.');
  });

  it('cire : sans-sceau et 1 au même pli → le 2 ne peut plus être 2e → échec dès ce pli', () => {
    const ks = [k('Malo', 'the', 1, '1'), k('Malo', 'sel', 1), k('Anouk', 'indigo', 1, '2')];
    const out = run([tr('Malo', ['the', 9], ['the', 1], ['sel', 1]), tr('Anouk', ['indigo', 1])], ks);
    expect(out).toEqual({ status: 'fail', reason: 'Le sceau 2 ne peut plus être la livraison n°2.', contract: 2 });
    expect(ks[2]!.doneAt).toBeNull(); // arrêté au premier pli
  });

  it('cire [1,2,3] : un sans-sceau livré en premier → échec certain à ce pli', () => {
    const ks = [k('Malo', 'the', 1, '1'), k('Anouk', 'sel', 1, '2'), k('Lea', 'indigo', 1, '3'), k('Malo', 'sel', 5)];
    const t: Table = { seats: SEATS, chef: 'Malo', contracts: ks, tricks: [tr('Malo', ['sel', 5])], totalTricks: 5, souffrant: null, porteur: null };
    expect(settleTrick(t, { n: 0, contracts: 4, tokens: ['1', '2', '3'], rules: [] }))
      .toEqual({ status: 'fail', reason: 'Le sceau 1 ne peut plus être la livraison n°1.', contract: 0 });
  });

  it('échec : le contrat en cause est indiqué (vol, sceau) ; règle sans contrat → pas d indice', () => {
    expect(run([tr('Malo', ['the', 7], ['the', 5])], [k('Malo', 'sel', 2), k('Anouk', 'the', 5)])).toMatchObject({ contract: 1 });
    expect(run([tr('Anouk', ['sel', 1])], [k('Malo', 'the', 1, '›'), k('Anouk', 'sel', 1, '››')])).toMatchObject({ contract: 1 });
    expect(run([tr('Anouk', ['sel', 3])], [k('Malo', 'the', 1)], [{ k: 'premierParEtoile' }])).not.toHaveProperty('contract');
  });

  it('noms par défaut : le fantôme s appelle « Fantôme »', () => {
    expect(reason(run([tr('fantome', ['the', 7], ['the', 5])], [k('Anouk', 'the', 5)]))).toBe('Fantôme a remporté Thé 5, promis à Anouk.');
  });

  it('cuivre : ›› avant › → échec ; un sans-sceau peut s intercaler', () => {
    expect(reason(run([tr('Anouk', ['sel', 1])], [k('Malo', 'the', 1, '›'), k('Anouk', 'sel', 1, '››')])))
      .toBe('Le sceau ›› est livré avant le sceau ›.');
    expect(reason(run([tr('Malo', ['the', 9], ['the', 1], ['sel', 1])], [k('Malo', 'the', 1, '›'), k('Malo', 'sel', 1, '››')])))
      .toBe('Les sceaux › et ›› sont livrés dans le même pli.');
    const ks = [k('Malo', 'the', 1, '›'), k('Lea', 'indigo', 1), k('Anouk', 'sel', 1, '››')];
    expect(run([tr('Malo', ['the', 1]), tr('Lea', ['indigo', 1]), tr('Anouk', ['sel', 1])], ks)).toEqual({ status: 'win' });
  });

  it('Ω : livré alors qu un autre reste → échec ; livré en dernier avec un autre au même pli → échec', () => {
    const msg = 'Le sceau Ω n’est pas la dernière livraison.';
    expect(reason(run([tr('Malo', ['the', 1])], [k('Malo', 'the', 1, 'Ω'), k('Anouk', 'sel', 1)]))).toBe(msg);
    expect(reason(run([tr('Malo', ['the', 9], ['the', 1], ['sel', 1])], [k('Malo', 'the', 1, 'Ω'), k('Malo', 'sel', 1)]))).toBe(msg);
    expect(run([tr('Anouk', ['sel', 1]), tr('Malo', ['the', 1])], [k('Malo', 'the', 1, 'Ω'), k('Anouk', 'sel', 1)]))
      .toEqual({ status: 'win' });
  });

  const nines: Card[] = [c('the', 9)];
  it.each<[string, Rule, Trick[], Partial<Table>, string]>([
    ['souffrant', { k: 'souffrant' }, [tr('Lea', ['sel', 3])], { souffrant: 'Lea' }, 'Lea est souffrant et a remporté un pli.'],
    ['chefSansRien', { k: 'chefSansRien' }, [tr('Malo', ['sel', 3])], {}, 'Le chef Malo a remporté un pli.'],
    ['chefAuPlusUn', { k: 'chefAuPlusUn' }, [tr('Malo', ['sel', 3]), tr('Malo', ['sel', 4])], {}, 'Le chef Malo a remporté plus d’un pli.'],
    ['premierParEtoile', { k: 'premierParEtoile' }, [tr('Anouk', ['sel', 3])], {}, 'Le premier pli est remporté par Sel 3, pas par une étoile.'],
    ['pasGagnant', { k: 'pasGagnant', cards: nines }, [tr('Anouk', ['the', 9])], {}, 'Un pli est remporté par Thé 9.'],
    ['aucuneLivraisonAvant', { k: 'aucuneLivraisonAvant', n: 2 }, [tr('Anouk', ['sel', 3]), tr('Malo', ['indigo', 3], ['the', 1])], {},
      'Thé 1 est apparu pendant les 2 premiers plis.'],
    ['premierEtDernier', { k: 'premierEtDernier' }, [tr('Anouk', ['sel', 3])], { porteur: 'Lea' }, 'Lea n’a pas remporté le premier pli.'],
  ])('%s violé → échec', (_, rule, tricks, extra, msg) => {
    expect(reason(run(tricks, [k('Malo', 'the', 1)], [rule], extra))).toBe(msg);
  });

  it('premierEtDernier : dernier pli perdu par le porteur → échec', () => {
    const ts = [tr('Lea', ['the', 1]), tr('Malo', ['sel', 2]), tr('Malo', ['sel', 3]), tr('Malo', ['sel', 4]), tr('Malo', ['sel', 5])];
    expect(reason(run(ts, [k('Lea', 'the', 1)], [{ k: 'premierEtDernier' }], { porteur: 'Lea' }))).toBe('Lea n’a pas remporté le dernier pli.');
  });

  it('chacunUnPli : tous livrés mais un siège sans pli → continue, puis win quand il en gagne un', () => {
    const r: Rule[] = [{ k: 'chacunUnPli' }];
    const ts = [tr('Malo', ['the', 1]), tr('Anouk', ['sel', 2])];
    expect(run(ts, [k('Malo', 'the', 1)], r)).toEqual({ status: 'continue' });
    expect(run([...ts, tr('Lea', ['sel', 3])], [k('Malo', 'the', 1)], r)).toEqual({ status: 'win' });
  });

  it('chacunUnPli : plus assez de plis → échec certain', () => {
    const ts = [tr('Malo', ['sel', 1]), tr('Malo', ['sel', 2]), tr('Malo', ['sel', 3]), tr('Malo', ['sel', 4])];
    expect(run(ts.slice(0, 3), [k('Malo', 'the', 1)], [{ k: 'chacunUnPli' }])).toEqual({ status: 'continue' });
    expect(reason(run(ts, [k('Malo', 'the', 1)], [{ k: 'chacunUnPli' }]))).toBe('Plus assez de plis pour que chacun en remporte un.');
  });

  it('chefExactement 2 : win à 2, échec à 3, échec certain si inatteignable', () => {
    const r: Rule[] = [{ k: 'chefExactement', n: 2 }];
    expect(run([tr('Malo', ['the', 1]), tr('Malo', ['sel', 2])], [k('Malo', 'the', 1)], r)).toEqual({ status: 'win' });
    expect(reason(run([tr('Malo', ['sel', 1]), tr('Malo', ['sel', 2]), tr('Malo', ['sel', 3])], [k('Anouk', 'the', 1)], r)))
      .toBe('Le chef Malo a remporté plus de 2 plis.');
    const ts = [tr('Anouk', ['sel', 1]), tr('Anouk', ['sel', 2]), tr('Anouk', ['sel', 3]), tr('Anouk', ['sel', 4])];
    expect(reason(run(ts, [k('Malo', 'the', 1)], r))).toBe('Le chef Malo ne peut plus remporter exactement 2 plis.');
  });

  it('premierEtDernier : tous livrés → continue jusqu au dernier pli', () => {
    const r: Rule[] = [{ k: 'premierEtDernier' }];
    const ts = [tr('Lea', ['the', 1]), tr('Malo', ['sel', 2]), tr('Malo', ['sel', 3]), tr('Malo', ['sel', 4])];
    expect(run(ts, [k('Lea', 'the', 1)], r, { porteur: 'Lea' })).toEqual({ status: 'continue' });
    expect(run([...ts, tr('Lea', ['sel', 5])], [k('Lea', 'the', 1)], r, { porteur: 'Lea' })).toEqual({ status: 'win' });
  });

  it('dernier pli sans réussite → « Plis épuisés »', () => {
    const ts = [1, 2, 3, 4, 5].map((v) => tr('Malo', ['sel', v]));
    expect(reason(run(ts, [k('Malo', 'the', 1)]))).toBe('Plis épuisés.');
  });

  it('noms : settleTrick accepte une fonction de nommage', () => {
    const t: Table = { seats: SEATS, chef: 'Malo', contracts: [k('Anouk', 'the', 5)], tricks: [tr('Malo', ['the', 7], ['the', 5])],
      totalTricks: 5, souffrant: null, porteur: null };
    const out = settleTrick(t, { n: 0, contracts: 1, tokens: [], rules: [] }, (s) => `M. ${s}`);
    expect(reason(out)).toBe('M. Malo a remporté Thé 5, promis à M. Anouk.');
  });
});

describe('lanterne', () => {
  const hand = [c('safran', 4), c('safran', 8), c('indigo', 7), c('the', 3), c('sel', 9), c('etoile', 3)];
  it('options', () => {
    expect(lanternOptions(hand, hand[0]!)).toEqual(['bas']);
    expect(lanternOptions(hand, hand[1]!)).toEqual(['haut']);
    expect(lanternOptions(hand, hand[2]!)).toEqual(['milieu']);
    expect(lanternOptions(hand, hand[5]!)).toEqual([]);
    expect(lanternOptions(hand, c('sel', 1))).toEqual([]);
    const h3 = [c('sel', 1), c('sel', 5), c('sel', 9)];
    expect(lanternOptions(h3, h3[1]!)).toEqual([]);
  });
  it('silenceAvant 3', () => {
    const m = { n: 0, contracts: 1, tokens: [], rules: [{ k: 'silenceAvant', n: 3 }] } as Mission;
    expect(lanternAllowed(m, 0)).toBe(false);
    expect(lanternAllowed(m, 1)).toBe(false);
    expect(lanternAllowed(m, 2)).toBe(true);
    expect(lanternAllowed({ ...m, rules: [] }, 0)).toBe(true);
  });
  it('passTargets', () => {
    expect(passTargets(['a', 'b'], 'gauche')).toEqual({ a: 'b', b: 'a' });
    expect(passTargets(['a', 'b'], 'droite')).toEqual({ a: 'b', b: 'a' });
    expect(passTargets(['a', 'b', 'c'], 'gauche')).toEqual({ a: 'b', b: 'c', c: 'a' });
    expect(passTargets(['a', 'b', 'c'], 'droite')).toEqual({ a: 'c', b: 'a', c: 'b' });
    const five = ids(5);
    expect(passTargets(five, 'gauche')['4']).toBe('0');
    expect(passTargets(five, 'droite')['0']).toBe('4');
  });
});
