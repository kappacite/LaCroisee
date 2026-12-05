import { describe, expect, it } from 'vitest';
import { createTestMatch } from '@webgames/sdk/testing';
import { applyAction, createMatch, deterministic, type ActionIntent, type GameDefinition } from '@webgames/sdk';
import rules from './rules.ts';
import type { State, View } from './rules.ts';
import { CARDS, count, type Face, type Kind } from './core.ts';

type M = ReturnType<typeof createTestMatch<State, View>>;
const mk = (players = 3, seed = 'test'): M => createTestMatch(rules, { players, seed });
const err = (res: { ok: boolean; error?: { message: string } }): string => (res.ok ? 'OK' : res.error!.message);
const S = (n: number): Face[] => Array.from({ length: n }, () => 'soleil');

/** Force le joueur du tour à l'étape `jouer` avec ces faces et cette main. Retourne [joueur, suivant, suivant du suivant...]. */
function force(m: M, hand: Kind[], faces: Face[] = S(3)): string[] {
  const s = m.state;
  s.step = 'jouer';
  s.faces = faces;
  s.toGive = 0;
  s.hands[s.turn] = hand;
  const i = s.seats.indexOf(s.turn);
  return s.seats.map((_, k) => s.seats[(i + k) % s.seats.length]!);
}

describe('zenith rules', () => {
  it('mise en place : 4 dés et 3 cartes chacun, premier joueur = le plus de Soleils', () => {
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const m = mk(4, seed);
      const s = m.state;
      for (const p of s.seats) {
        expect(s.dice[p]).toBe(4);
        expect(s.hands[p]).toHaveLength(3);
      }
      expect(s.pile.draw).toHaveLength(36 - 12);
      expect(m.active).toEqual([s.turn]);
      expect(s.startRolls.length).toBeGreaterThanOrEqual(4);
      if (!s.startRolls.some((l) => l.startsWith('Égalité'))) {
        const suns = Object.fromEntries(s.startRolls.map((l) => [l.match(/^@\{(\d)\}/)![1]!, Number(l.match(/(\d) Soleils?/)?.[1] ?? 0)]));
        expect(suns[s.turn]).toBe(Math.max(...Object.values(suns)));
      }
    }
  });

  it('lancer pioche 1 carte par Courrier puis demande de donner chaque Corde', () => {
    const m = mk();
    const t = m.state.turn;
    m.state.dice[t] = 30; // assez de dés pour avoir Courriers et Cordes
    const before = m.state.hands[t]!.length;
    expect(m.tryAct(m.state.seats.find((p) => p !== t)!, 'lancer', {}).ok).toBe(false);
    m.act(t, 'lancer', {});
    const s = m.state;
    expect(s.faces).toHaveLength(30);
    expect(count(s.faces, 'courrier')).toBeGreaterThan(0);
    expect(s.hands[t]).toHaveLength(before + count(s.faces, 'courrier'));
    expect(s.toGive).toBe(count(s.faces, 'corde'));
    expect(s.step).toBe('donner');
    expect(err(m.tryAct(t, 'jouer', { card: 'calme' }))).toBe('Donne d’abord tes Cordes.');
    expect(err(m.tryAct(t, 'terminer', {}))).toBe('Donne d’abord tes Cordes.');
    expect(err(m.tryAct(t, 'donner', { to: t }))).toBe('Tu ne peux pas te donner un dé.');
    const other = s.seats.find((p) => p !== t)!;
    const n = s.toGive;
    for (let i = 0; i < n; i++) m.act(t, 'donner', { to: other });
    expect(m.state.dice[t]).toBe(30 - n);
    expect(m.state.dice[other]).toBe(4 + n);
    expect(m.state.step).toBe('jouer');
    expect(err(m.tryAct(t, 'donner', { to: other }))).toBe('Ce n’est pas le moment.');
  });

  it('jouer une carte trop chère est refusé avec le nombre de Soleils', () => {
    const m = mk();
    const [t, b] = force(m, ['troc', 'calme'], ['soleil', 'nuage']);
    expect(err(m.tryAct(t!, 'jouer', { card: 'troc', target: b }))).toBe('Il te faut 2 Soleils pour jouer Troc.');
    expect(err(m.tryAct(t!, 'jouer', { card: 'calme' }))).toBe('Choisis un adversaire.');
    expect(err(m.tryAct(t!, 'jouer', { card: 'abordage', target: b }))).toBe('Tu n’as pas cette carte.');
    expect(m.tryAct(t!, 'jouer', { card: 'calme', target: b }).ok).toBe(true);
  });

  it('Larguer un sac interdit avec 2 Cordes', () => {
    const m = mk();
    const [t] = force(m, ['larguer'], ['soleil', 'corde', 'corde']);
    expect(err(m.tryAct(t!, 'jouer', { card: 'larguer' }))).toBe('Larguer un sac est interdit après 2 Cordes.');
    m.state.faces = ['soleil', 'corde'];
    m.act(t!, 'jouer', { card: 'larguer' });
    expect(m.state.dice[t!]).toBe(3);
    expect(m.state.pile.discard).toEqual(['larguer']);
  });

  it('Bourrasque : la victime devient active, garde 1 carte, le tour passe ensuite', () => {
    const m = mk();
    const [t, b, c] = force(m, ['bourrasque']);
    m.state.hands[b!] = ['calme', 'troc', 'troc'];
    expect(err(m.tryAct(t!, 'jouer', { card: 'bourrasque', target: t }))).toBe('Choisis un adversaire.');
    m.state.hands[c!] = ['vent'];
    expect(err(m.tryAct(t!, 'jouer', { card: 'bourrasque', target: c }))).toBe(`@{${c}} n’a pas 2 cartes.`);
    m.act(t!, 'jouer', { card: 'bourrasque', target: b });
    expect(m.active).toEqual([b]);
    expect(m.view(b!).view.pending).toEqual({ k: 'bourrasque', who: [b] });
    expect(m.tryAct(t!, 'terminer', {}).ok).toBe(false);
    expect(m.tryAct(t!, 'lancer', {}).ok).toBe(false);
    expect(err(m.tryAct(b!, 'garder', { cards: ['calme', 'troc'] }))).toBe('Garde exactement 1 carte.');
    expect(err(m.tryAct(b!, 'garder', { cards: ['vent'] }))).toBe('Tu n’as pas ces cartes.');
    m.act(b!, 'garder', { cards: ['troc'] });
    expect(m.state.hands[b!]).toEqual(['troc']);
    expect(m.state.pile.discard.sort()).toEqual(['bourrasque', 'calme', 'troc']);
    expect(m.state.pending).toBeNull();
    expect(m.state.turn).toBe(b);
    expect(m.active).toEqual([b]);
  });

  it('Tempête : tous ceux à plus de 2 cartes choisissent, en parallèle', () => {
    const m = mk(4);
    const [t, b, c, d] = force(m, ['tempete'], S(2));
    m.state.hands[b!] = ['calme', 'troc', 'vent'];
    m.state.hands[c!] = ['calme', 'troc'];
    m.state.hands[d!] = ['calme', 'troc', 'vent', 'larguer'];
    m.act(t!, 'jouer', { card: 'tempete' });
    expect([...m.active].sort()).toEqual([b!, d!].sort());
    expect(m.view(d!).view.pending!.k).toBe('tempete');
    expect([...m.view(d!).view.pending!.who].sort()).toEqual([b!, d!].sort());
    expect(m.tryAct(t!, 'terminer', {}).ok).toBe(false);
    expect(m.tryAct(c!, 'garder', { cards: ['calme', 'troc'] }).ok).toBe(false);
    expect(err(m.tryAct(b!, 'garder', { cards: ['calme'] }))).toBe('Garde exactement 2 cartes.');
    m.act(d!, 'garder', { cards: ['calme', 'troc'] });
    expect(m.active).toEqual([b]);
    expect(m.state.turn).toBe(t);
    m.act(b!, 'garder', { cards: ['troc', 'vent'] });
    expect(m.state.pending).toBeNull();
    expect(m.state.turn).toBe(b);
    expect(m.state.hands[c!]).toEqual(['calme', 'troc']);
    expect(m.state.hands[d!]).toHaveLength(2);
  });

  it('Tempête sans personne à plus de 2 cartes : le tour passe', () => {
    const m = mk();
    const [t, b, c] = force(m, ['tempete'], S(2));
    m.state.hands[b!] = ['calme']; m.state.hands[c!] = [];
    m.act(t!, 'jouer', { card: 'tempete' });
    expect(m.state.pending).toBeNull();
    expect(m.state.turn).toBe(b);
  });

  it('Vent tournant inverse le sens et le même joueur rejoue', () => {
    const m = mk();
    const [t, b, c] = force(m, ['vent']);
    m.act(t!, 'jouer', { card: 'vent' });
    expect(m.state.dir).toBe(-1);
    expect(m.state.turn).toBe(t);
    expect(m.state.step).toBe('lancer');
    expect(m.active).toEqual([t]);
    m.act(t!, 'lancer', {});
    for (let n = m.state.toGive; n > 0; n--) m.act(t!, 'donner', { to: b });
    m.act(t!, 'terminer', {});
    expect(m.state.turn).toBe(c); // sens inversé : le précédent
  });

  it('Calme plat ×2 : deux tours sautés', () => {
    const m = mk();
    const [t, b, c] = force(m, ['calme'], S(1));
    m.act(t!, 'jouer', { card: 'calme', target: b });
    expect(m.state.turn).toBe(c); // la carte est posée, b saute aussitôt son tour
    expect(m.state.calme[b!]).toBe(0);
    const m2 = mk();
    const [t2, b2, c2] = force(m2, [], S(1));
    m2.state.calme[b2!] = 2;
    m2.act(t2!, 'terminer', {});
    expect(m2.state.turn).toBe(c2);
    expect(m2.state.calme[b2!]).toBe(1);
    m2.state.step = 'jouer';
    m2.act(c2!, 'terminer', {});
    expect(m2.state.turn).toBe(t2);
    m2.state.step = 'jouer';
    m2.act(t2!, 'terminer', {});
    expect(m2.state.turn).toBe(c2); // b a sauté son second tour
    expect(m2.state.calme[b2!]).toBe(0);
    expect(m2.state.log.filter((l) => l === `@{${b2}} saute son tour.`)).toHaveLength(2);
  });

  it('Calme plat reste posé jusqu’au tour sauté, puis est défaussé', () => {
    const m = mk();
    const [t, b, c] = force(m, ['calme'], S(1));
    const before = m.state.pile.discard.length;
    m.act(t!, 'jouer', { card: 'calme', target: c });
    expect(m.state.pile.discard.length).toBe(before); // posé devant c
    expect(m.state.turn).toBe(b);
    m.state.step = 'jouer';
    m.act(b!, 'terminer', {});
    expect(m.state.turn).toBe(t); // c a sauté son tour
    expect(m.state.pile.discard.length).toBe(before + 1);
    expect(m.state.pile.discard.at(-1)).toBe('calme');
  });

  it('Alizé et Tourbillon : mains / dés passent au voisin du sens choisi', () => {
    const m = mk();
    const [t, b, c] = force(m, ['alize'], S(2));
    m.state.hands[b!] = ['calme']; m.state.hands[c!] = ['vent', 'vent'];
    expect(err(m.tryAct(t!, 'jouer', { card: 'alize' }))).toBe('Choisis un sens.');
    m.act(t!, 'jouer', { card: 'alize', dir: 'gauche' }); // gauche = siège suivant
    expect(m.state.hands[b!]).toEqual([]); // b reçoit la main de t (vide après avoir joué Alizé)
    expect(m.state.hands[c!]).toEqual(['calme']);
    expect(m.state.hands[t!]).toEqual(['vent', 'vent']);

    const m2 = mk();
    const [t2, b2, c2] = force(m2, ['tourbillon'], S(2));
    m2.state.dice[t2!] = 1; m2.state.dice[b2!] = 2; m2.state.dice[c2!] = 3;
    m2.act(t2!, 'jouer', { card: 'tourbillon', dir: 'droite' }); // droite = siège précédent
    expect(m2.state.dice).toEqual({ [t2!]: 2, [b2!]: 3, [c2!]: 1 });
    expect(m2.state.winner).toBeNull();
  });

  it('donner son dernier dé fait gagner tout de suite ; plus aucune action acceptée', () => {
    const m = mk();
    const t = m.state.turn;
    const b = m.state.seats.find((p) => p !== t)!;
    m.state.dice[t] = 1;
    m.state.step = 'donner';
    m.state.faces = ['corde'];
    m.state.toGive = 1;
    m.act(t, 'donner', { to: b });
    expect(m.state.winner).toBe(t);
    expect(m.result?.winners).toEqual([t]);
    for (const p of m.state.seats) expect(m.tryAct(p, 'lancer', {}).ok).toBe(false);
    expect(m.view(b).view.winner).toBe(t);
  });

  it('Grand largage avec 1 dé : victoire', () => {
    const m = mk();
    const [t] = force(m, ['grandLargage'], S(3));
    m.state.dice[t!] = 1;
    m.act(t!, 'jouer', { card: 'grandLargage' });
    expect(m.state.dice[t!]).toBe(0);
    expect(m.result?.winners).toEqual([t]);
  });

  it('la victoire suit l’ordre : joueur actif d’abord (Abordage échangeant 0 dé)', () => {
    const m = mk();
    const [t, b] = force(m, ['abordage'], S(3));
    m.state.dice[b!] = 4;
    m.state.dice[t!] = 1;
    m.act(t!, 'jouer', { card: 'abordage', target: b });
    expect(m.state.dice[t!]).toBe(4);
    expect(m.state.dice[b!]).toBe(1);
    expect(m.state.winner).toBeNull();
  });

  it('pioche et défausse vides : pioche à l’aveugle chez un adversaire', () => {
    const m = mk();
    const t = m.state.turn;
    const [, b, c] = force(m, ['calme']);
    m.state.step = 'lancer';
    m.state.dice[t] = 30;
    m.state.pile = { draw: [], discard: [] };
    m.state.hands[b!] = ['troc', 'vent'];
    m.state.hands[c!] = ['alize'];
    m.act(t, 'lancer', {});
    const left = count(m.state.faces, 'courrier');
    expect(m.state.pending).toEqual({ k: 'aveugle', drawer: t, left, then: 'donner' });
    expect(m.active).toEqual([t]);
    expect(m.view(b!).view.pending).toEqual({ k: 'aveugle', who: [t] });
    expect(err(m.tryAct(t, 'donner', { to: b }))).toBe('Attends le choix des autres joueurs.');
    expect(err(m.tryAct(t, 'aveugle', { from: t, index: 0 }))).toBe('Choisis un adversaire.');
    expect(err(m.tryAct(t, 'aveugle', { from: c, index: 1 }))).toBe('Cette position n’existe pas.');
    m.act(t, 'aveugle', { from: c!, index: 0 });
    expect(m.state.hands[t]).toEqual(['calme', 'alize']);
    expect(m.state.hands[c!]).toEqual([]);
    expect(m.state.log.at(-1)).toBe(`@{${t}} prend une carte à l’aveugle à @{${c!}}.`);
    if (left > 1) expect(m.state.pending).toEqual({ k: 'aveugle', drawer: t, left: left - 1, then: 'donner' });
    while (m.state.pending && m.state.hands[b!]!.length) m.act(t, 'aveugle', { from: b!, index: 0 });
    // plus aucune carte chez les autres : la pioche s'arrête là
    expect(m.state.pending).toBeNull();
    expect(m.state.hands[t]!.length).toBeLessThanOrEqual(1 + 3);
  });

  it('pioche à l’aveugle : personne n’a de carte → rien ; défausse remélangée sinon', () => {
    const m = mk();
    const t = m.state.turn;
    const [, b, c] = force(m, []);
    m.state.step = 'lancer';
    m.state.dice[t] = 30;
    m.state.pile = { draw: [], discard: [] };
    m.state.hands[b!] = []; m.state.hands[c!] = [];
    m.act(t, 'lancer', {});
    expect(m.state.pending).toBeNull();
    expect(m.state.hands[t]).toEqual([]);

    const m2 = mk();
    const t2 = m2.state.turn;
    force(m2, []);
    m2.state.step = 'lancer';
    m2.state.dice[t2] = 30;
    m2.state.pile = { draw: [], discard: ['troc', 'vent', 'calme', 'alize', 'larguer', 'grappin', 'tempete', 'abordage', 'courrier', 'bourrasque', 'tourbillon', 'grandLargage', 'troc', 'vent', 'calme', 'alize', 'larguer', 'grappin', 'tempete', 'abordage', 'courrier', 'bourrasque', 'tourbillon', 'grandLargage'] };
    m2.act(t2, 'lancer', {});
    expect(m2.state.pending).toBeNull();
    expect(m2.state.hands[t2]!.length).toBe(count(m2.state.faces, 'courrier'));
    expect(m2.state.log).toContain('La défausse est remélangée pour former la pioche.');
  });

  it('la vue ne contient pas la main des autres ni la carte volée par Grappin', () => {
    const m = mk();
    const [t, b, c] = force(m, ['grappin']);
    m.state.hands[b!] = ['abordage'];
    m.state.hands[c!] = ['grandLargage'];
    for (const p of [t!, b!, c!]) {
      const v = m.view(p).view;
      expect(Object.keys(v)).not.toContain('hands');
      expect(v.hand).toEqual(m.state.hands[p]);
    }
    expect(JSON.stringify(m.view(c!).view)).not.toContain('abordage');
    expect(JSON.stringify(m.view(t!).view)).not.toContain('abordage');
    expect(m.view(t!).view.cards).toEqual({ [t!]: 1, [b!]: 1, [c!]: 1 });
    m.act(t!, 'jouer', { card: 'grappin', target: b });
    expect(m.state.hands[t!]).toEqual(['abordage']);
    expect(JSON.stringify(m.view(c!).view)).not.toContain('abordage');
    expect(JSON.stringify(m.view(b!).view)).not.toContain('abordage');
    expect(m.view(c!).view.lastDiscard).toBe('grappin');
    expect(m.view(c!).view.log.at(-1)).toBe(`@{${t}} prend une carte à @{${b}}.`);
  });

  it('Grappin : sans carte chez les autres, pioche 1 ; avec cartes, la cible doit en avoir', () => {
    const m = mk();
    const [t, b, c] = force(m, ['grappin']);
    m.state.hands[b!] = ['calme']; m.state.hands[c!] = [];
    expect(err(m.tryAct(t!, 'jouer', { card: 'grappin', target: c }))).toBe(`@{${c}} n’a pas de carte.`);
    expect(err(m.tryAct(t!, 'jouer', { card: 'grappin' }))).toBe('Choisis un adversaire.');
    m.state.hands[b!] = [];
    const top = m.state.pile.draw[0]!;
    m.act(t!, 'jouer', { card: 'grappin' });
    expect(m.state.hands[t!]).toEqual([top]);
    expect(m.state.turn).toBe(b);
  });

  it('Troc et Abordage échangent main et dés', () => {
    const m = mk();
    const [t, b] = force(m, ['troc'], S(2));
    m.state.hands[b!] = ['vent', 'vent'];
    m.act(t!, 'jouer', { card: 'troc', target: b });
    expect(m.state.hands[t!]).toEqual(['vent', 'vent']);
    expect(m.state.hands[b!]).toEqual([]);
    const m2 = mk();
    const [t2, b2] = force(m2, ['abordage'], S(3));
    m2.state.dice[b2!] = 2;
    m2.act(t2!, 'jouer', { card: 'abordage', target: b2 });
    expect(m2.state.dice[t2!]).toBe(2);
    expect(m2.state.dice[b2!]).toBe(4);
  });

  it('Courrier express pioche 3 et termine le tour', () => {
    const m = mk();
    const [t, b] = force(m, ['courrier'], S(1));
    m.act(t!, 'jouer', { card: 'courrier' });
    expect(m.state.hands[t!]).toHaveLength(3);
    expect(m.state.turn).toBe(b);
  });

  it('legalActions = exactement les coups acceptés', () => {
    const def = rules as unknown as GameDefinition<State, unknown>;
    const kinds = Object.keys(CARDS) as Kind[];
    const key = (a: ActionIntent): string => a.name + JSON.stringify(a.payload, (_, v: unknown) =>
      Array.isArray(v) ? [...v].sort() : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => x.localeCompare(y))) : v);
    let checked = 0;
    const kinds_seen = new Set<string>();
    for (const [players, seed] of [[2, 'l1'], [3, 'l2'], [4, 'l3'], [5, 'l4'], [3, 'l5'], [6, 'l6']] as const) {
      let match = deterministic(() => createMatch(def, { playerCount: players, seed }));
      const seats = match.players;
      const candidates: ActionIntent[] = [{ name: 'lancer', payload: {} }, { name: 'terminer', payload: {} }];
      for (const to of [...seats, 'zz']) candidates.push({ name: 'donner', payload: { to } });
      for (const card of kinds) {
        candidates.push({ name: 'jouer', payload: { card } });
        for (const target of [...seats, 'zz']) candidates.push({ name: 'jouer', payload: { card, target } });
        for (const dir of ['gauche', 'droite']) {
          candidates.push({ name: 'jouer', payload: { card, dir } });
          candidates.push({ name: 'jouer', payload: { card, target: seats[1], dir } });
        }
        candidates.push({ name: 'garder', payload: { cards: [card] } });
        for (const k2 of kinds) candidates.push({ name: 'garder', payload: { cards: [card, k2] } });
      }
      for (const from of [...seats, 'zz']) for (let index = -1; index < 6; index++) candidates.push({ name: 'aveugle', payload: { from, index } });
      for (let step = 0; step < 60 && !match.result; step++) {
        // enrichit les états : mains plus fournies de temps en temps
        if (step % 7 === 3) for (const p of seats) match.game.hands[p]!.push(kinds[(step + Number(p)) % kinds.length]!, kinds[(step * 3 + Number(p)) % kinds.length]!);
        kinds_seen.add(`${match.game.step}${match.game.pending?.k ?? ''}`);
        const picks: Array<[string, ActionIntent]> = [];
        for (const p of seats) {
          const legal = def.legalActions!(match.game, p);
          const legalKeys = new Set(legal.map(key));
          for (const a of candidates) {
            const ok = deterministic(() => applyAction(def, match, p, a)).ok;
            expect(ok, `${p} ${key(a)}`).toBe(legalKeys.has(key(a)));
            checked++;
          }
          if (legal.length) picks.push([p, legal[(match.seq * 7919 + Number(p) * 104729) % legal.length]!]);
        }
        if (!picks.length) break;
        const [p, a] = picks[(match.seq * 31) % picks.length]!;
        const r = deterministic(() => applyAction(def, match, p, a));
        if (!r.ok) throw new Error(`${p} ${key(a)} refusé (${r.error.message})`);
        match = r.match;
      }
    }
    expect(checked).toBeGreaterThan(1000);
    expect(kinds_seen.size).toBeGreaterThan(2);
  }, 120_000);
});
