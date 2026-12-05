import { describe, expect, it } from 'vitest';
import { createTestMatch } from '@webgames/sdk/testing';
import rules from './rules.ts';
import type { State, View } from './rules.ts';
import { act, choices, type Perso } from './core.ts';

type M = ReturnType<typeof createTestMatch<State, View>>;
const mk = (players = 3, seed = 'test'): M => createTestMatch(rules, { players, seed });
const err = (res: { ok: boolean; error?: { message: string } }): string => (res.ok ? 'OK' : res.error!.message);

/** Remplace une carte de la main de `p` (de la maison `house`) par ce personnage ; renvoie son id. */
function give(m: M, p: string, perso: Perso, house = m.state.houses[p]![0]!): number {
  const card = m.state.hands[p]!.find((v) => v.house === house && !m.state.c.flat().includes(v))!;
  card.p = perso;
  return card.id;
}
const order = (m: M): [string, string, string] => { const s = m.state; const i = s.seats.indexOf(s.first); return s.seats.map((_, k) => s.seats[(i + k) % s.seats.length]!) as [string, string, string]; };
const order2 = (m: M): string => m.state.first;
const where = (k: 'gauche' | 'droite' | 'centre') => ({ k });

describe('masques rules', () => {
  it('mise en place : 7 en main, 3 au vestiaire, 1 Faveur ; à 2 : 2 cartes de chaque maison', () => {
    const m = mk(4);
    const s = m.state;
    for (const p of s.seats) { expect(s.hands[p]).toHaveLength(7); expect(s.scores[p]).toBe(1); }
    expect(s.vestiaire).toHaveLength(12);
    expect(m.active).toEqual([s.first]);
    const m2 = mk(2);
    const s2 = m2.state;
    for (const p of s2.seats) {
      expect(s2.hands[p]).toHaveLength(4);
      for (const h of s2.houses[p]!) expect(s2.hands[p]!.filter((v) => v.house === h)).toHaveLength(2);
    }
    expect(s2.houses).toEqual({ '0': [0, 2], '1': [1, 3] });
    expect(Object.values(s2.decks).map((d) => d.length)).toEqual([5, 5, 5, 5]);
    expect(s2.vestiaire).toHaveLength(12);
  });

  it('la vue expose mes maisons déjà posées cette manche (2 joueurs : une seule des deux)', () => {
    const m = mk(2);
    const x = order2(m);
    expect(m.view(x).view.placed).toEqual([]);
    const id = m.state.hands[x]!.find((v) => v.house === m.state.houses[x]![0])!.id;
    m.act(x, 'poser', { card: id, where: { k: 'centre' } });
    expect(m.view(x).view.placed).toEqual([m.state.houses[x]![0]]);
  });

  it('placement dans le sens horaire depuis le premier joueur ; poser ailleurs est refusé avec une raison', () => {
    const m = mk(3);
    const [x, y, z] = order(m);
    const a = give(m, x, 'garde'), b = give(m, y, 'garde'), c = give(m, z, 'garde');
    expect(err(m.tryAct(z, 'poser', { card: c, where: where('centre') }))).toContain('not active');
    expect(err(m.tryAct(x, 'poser', { card: b, where: where('centre') }))).toBe('Tu n’as pas cette carte.');
    expect(err(m.tryAct(x, 'poser', { card: a, where: where('gauche') }))).toBe('Tu ne peux pas poser ici.');
    m.act(x, 'poser', { card: a, where: where('centre') });
    expect(err(m.tryAct(y, 'poser', { card: b, where: { k: 'pile', i: 0 } }))).toBe('Tu ne peux pas poser ici.');
    m.act(y, 'poser', { card: b, where: where('droite') });
    expect(m.active).toEqual([z]);
    m.act(z, 'poser', { card: c, where: where('gauche') });
    expect(m.state.phase).toBe('resolution');
    expect(m.state.c.map((p) => p[0]!.owner)).toEqual([z, x, y]);
    expect(m.active).toEqual([z]);
  });

  /** Pose 3 cartes en manche 1 (joueurs 0,1,2) : cortège [p0, p1, p2]. */
  function table(persos: [Perso, Perso, Perso]): M {
    const m = mk(3);
    const [x, y, z] = order(m);
    m.act(x, 'poser', { card: give(m, x, persos[0]), where: where('centre') });
    m.act(y, 'poser', { card: give(m, y, persos[1]), where: where('droite') });
    m.act(z, 'poser', { card: give(m, z, persos[2]), where: where('droite') });
    return m;
  }

  it('résolution : laisser masqué +1 sur la carte ; démasquer encaisse puis agit', () => {
    const m = table(['comtesse', 'garde', 'pretendant']);
    const [x, y, z] = order(m);
    expect(err(m.tryAct(y, 'masque', { garder: true }))).toContain('not active');
    expect(err(m.tryAct(x, 'cible', { choice: { target: 1 } }))).toContain('Choisis d’abord');
    m.act(x, 'masque', { garder: true });
    expect(m.view(z).view.cortege[0]).toMatchObject({ favor: 1, masked: true, p: null });
    expect(m.state.scores[x]).toBe(1);
    m.act(y, 'masque', { garder: false });
    expect(m.view(x).view.waiting).toEqual({ who: y, k: 'cible' });
    expect(m.view(y).view.options).toEqual([{ target: 0 }, { target: 2 }]);
    expect(err(m.tryAct(y, 'cible', { choice: { target: 1 } }))).toBe('Cette cible n’est pas possible.');
    m.act(y, 'cible', { choice: { target: 0 } });
    expect(m.state.scores[y]).toBe(2); // 1 + éliminer
    expect(m.state.out.map((v) => v.p)).toEqual(['comtesse']);
    // la Garde a gardé sa place : la carte de droite est résolue juste après
    expect(m.state.current).toBe(1);
    m.act(z, 'masque', { garder: false });
    expect(m.state.scores[z]).toBe(3); // prétendant +2
    expect(m.state.phase).toBe('placement');
    expect(m.state.round).toBe(2);
  });

  it('carte déjà démasquée : l’action se répète sans question si une seule cible', () => {
    const m = mk(3);
    const [x, y, z] = order(m);
    m.act(x, 'poser', { card: give(m, x, 'garde'), where: where('centre') });
    m.state.c[0]![0]!.masked = false; // Garde démasquée à une manche précédente
    m.act(y, 'poser', { card: give(m, y, 'complot'), where: where('droite') });
    m.act(z, 'poser', { card: give(m, z, 'complot'), where: where('droite') });
    // la Garde (voisin unique) élimine le Complot de droite sans rien demander
    expect(m.state.out.map((v) => v.p)).toEqual(['complot']);
    expect(m.state.scores[x]).toBe(2);
    expect(m.state.c).toHaveLength(2);
    expect(m.state.current).toBe(1);
    expect(m.active).toEqual([z]);
  });

  it('fin de manche : le premier joueur passe au suivant ; à 2 chaque joueur pioche 1 par maison', () => {
    const m = table(['comtesse', 'comtesse', 'comtesse']);
    const [x, y] = order(m);
    for (let n = 0; n < 3; n++) m.act(m.active[0]!, 'masque', { garder: true });
    expect(m.state.first).toBe(y);
    expect(m.active).toEqual([y]);
    expect(m.state.round).toBe(2);
    expect(m.state.c.map((p) => p[0]!.favor)).toEqual([1, 1, 1]);
    expect(x).not.toBe(y);

    const d = mk(2);
    const s0 = d.state;
    const S = () => d.state;
    const [f, o] = [s0.first, s0.seats.find((q) => q !== s0.first)!];
    const [h1, h2] = s0.houses[f]!;
    const c1 = S().hands[f]!.find((v) => v.house === h1)!.id;
    d.act(f, 'poser', { card: c1, where: where('centre') });
    expect(err(d.tryAct(f, 'poser', { card: S().hands[f]!.find((v) => v.house === h1)!.id, where: where('droite') }))).toBe('Tu as déjà posé un invité de cette maison.');
    expect(d.active).toEqual([f]);
    d.act(f, 'poser', { card: S().hands[f]!.find((v) => v.house === h2)!.id, where: where('droite') });
    expect(d.active).toEqual([o]);
    const [g1, g2] = s0.houses[o]!;
    d.act(o, 'poser', { card: S().hands[o]!.find((v) => v.house === g1)!.id, where: where('gauche') });
    d.act(o, 'poser', { card: S().hands[o]!.find((v) => v.house === g2)!.id, where: where('gauche') });
    expect(S().phase).toBe('resolution');
    for (let n = 0; n < 4; n++) d.act(d.active[0]!, 'masque', { garder: true });
    expect(S().phase).toBe('placement');
    expect(S().first).toBe(o);
    for (const p of s0.seats) {
      expect(S().hands[p]).toHaveLength(4);
      for (const h of s0.houses[p]!) expect(S().hands[p]!.filter((v) => v.house === h)).toHaveLength(2);
    }
    expect(Object.values(S().decks).map((q) => q.length)).toEqual([4, 4, 4, 4]);
  });

  it('fin : 6 manches, gagnant = Faveur max, égalité départagée par les cartes dans le cortège', () => {
    const m = mk(3);
    // 6 manches où chacun laisse masqué : égalité parfaite sur la Faveur et les cartes → victoire partagée
    for (let r = 0; r < 6; r++) {
      for (let n = 0; n < 3; n++) {
        const p = m.active[0]!;
        const card = m.state.hands[p]![0]!;
        m.act(p, 'poser', { card: card.id, where: m.state.c.length === 0 ? where('centre') : where('droite') });
      }
      while (m.state.phase === 'resolution') m.act(m.active[0]!, 'masque', { garder: true });
    }
    expect(m.state.phase).toBe('fin');
    expect(m.active).toEqual([]);
    expect(m.state.c).toHaveLength(18);
    expect(m.result!.winners.sort()).toEqual(['0', '1', '2']);
    expect(m.result!.scores).toEqual({ '0': 1, '1': 1, '2': 1 });
    expect(err(m.tryAct('0', 'masque', { garder: true }))).toBe('game is over');
  });

  it('égalité de Faveur : le plus de cartes dans le cortège gagne', () => {
    const m = mk(3);
    const s = m.state;
    s.phase = 'fin';
    s.scores = { '0': 5, '1': 5, '2': 3 };
    const mkInv = (owner: string, id: number) => [{ id, p: 'garde' as Perso, house: 0, owner, masked: true, favor: 0 }];
    s.c = [mkInv('0', 90), [...mkInv('1', 91), ...mkInv('1', 92)], mkInv('2', 93)];
    expect(m.view('0').view.winners).toEqual(['1']);
  });

  it('la vue ne montre jamais le personnage d’un invité masqué d’un autre ni le vestiaire', () => {
    const m = table(['poison', 'decret', 'traquenard']);
    const [x, y] = order(m);
    for (const viewer of m.state.seats) {
      const v = m.view(viewer).view;
      v.cortege.forEach((c, i) => expect(c.p).toBe(c.owner === viewer ? m.state.c[i]![0]!.p : null));
      const json = JSON.stringify(v);
      for (const c of m.state.vestiaire) expect(json).not.toContain(`"id":${c.id},`);
      for (const q of m.state.seats.filter((o) => o !== viewer)) {
        for (const c of m.state.hands[q]!) expect(json).not.toContain(`"id":${c.id},`);
      }
    }
    const refus = [err(m.tryAct(y, 'masque', { garder: true })), err(m.tryAct(x, 'cible', { choice: { target: 1 } }))].join(' ');
    expect(refus).not.toMatch(/Poison|Décret|Traquenard/);
    m.act(x, 'masque', { garder: false }); // Poison démasqué : peut viser n'importe quel invité
    expect(m.view(x).view.options).toHaveLength(3);
    const logs = m.view(order(m)[2]!).view.log.join(' ');
    expect(logs).toContain('Poison');
    expect(logs).not.toMatch(/Décret|Traquenard/);
  });

  it('manche 2 : poser sur sa propre pile est permis, sur la pile d’une autre maison refusé', () => {
    const m = table(['comtesse', 'comtesse', 'comtesse']);
    const [x, y] = order(m);
    while (m.state.phase === 'resolution') m.act(m.active[0]!, 'masque', { garder: true });
    expect(m.active).toEqual([y]);
    const card = give(m, y, 'garde');
    expect(err(m.tryAct(y, 'poser', { card, where: { k: 'pile', i: 0 } }))).toBe('Tu ne peux pas poser ici.');
    m.act(y, 'poser', { card, where: { k: 'pile', i: 1 } });
    expect(m.state.c[1]!.map((v) => v.owner)).toEqual([y, y]);
    expect(m.state.c[0]).toHaveLength(1);
    expect(x).not.toBe(y);
  });

  it('curseur : la carte découverte sous une carte qui part est résolue juste après (piles à gauche disparues)', () => {
    const m = table(['comtesse', 'comtesse', 'comtesse']);
    const [x, y, z] = order(m);
    while (m.state.phase === 'resolution') m.act(m.active[0]!, 'masque', { garder: true });
    m.act(y, 'poser', { card: give(m, y, 'poison'), where: { k: 'pile', i: 1 } });
    m.act(z, 'poser', { card: give(m, z, 'comtesse'), where: where('droite') });
    m.act(x, 'poser', { card: give(m, x, 'comtesse'), where: where('droite') });
    m.act(x, 'masque', { garder: true }); // pile 0
    m.act(y, 'masque', { garder: false }); // Poison élimine la pile 0 (disparaît) : il part, découvre la carte dessous
    m.act(y, 'cible', { choice: { target: 0 } });
    expect(m.state.c.map((p) => p.length)).toEqual([1, 1, 1, 1]);
    expect(m.state.current).toBe(0);
    expect(m.state.c[0]![0]!.owner).toBe(y);
    expect(m.view(y).view.waiting).toEqual({ who: y, k: 'masque' });
  });

  it('curseur : Poison en 3e position élimine la 1re ; la carte suivante est encore résolue', () => {
    const m = mk(4);
    const [a, b, c, d] = order(m) as unknown as [string, string, string, string];
    m.act(a, 'poser', { card: give(m, a, 'comtesse'), where: where('centre') });
    m.act(b, 'poser', { card: give(m, b, 'comtesse'), where: where('droite') });
    m.act(c, 'poser', { card: give(m, c, 'poison'), where: where('droite') });
    m.act(d, 'poser', { card: give(m, d, 'comtesse'), where: where('droite') });
    m.act(a, 'masque', { garder: true });
    m.act(b, 'masque', { garder: true });
    m.act(c, 'masque', { garder: false });
    m.act(c, 'cible', { choice: { target: 0 } });
    expect(m.state.c.map((p) => p[0]!.owner)).toEqual([b, d]);
    expect(m.state.current).toBe(1);
    expect(m.view(d).view.waiting).toEqual({ who: d, k: 'masque' });
  });

  it('curseur : un Décret qui déplace une carte à sa gauche ne fait pas résoudre une pile restée derrière le curseur', () => {
    const m = mk(3);
    const s = m.state;
    const a = s.first;
    const inv = (id: number, p: Perso, masked: boolean) => ({ id, p, house: 0, owner: a, masked, favor: 0 });
    const [u, t, poison, decret, e] = [inv(100, 'garde', true), inv(101, 'garde', true), inv(102, 'poison', false), inv(103, 'decret', false), inv(104, 'garde', true)];
    s.round = 2; s.phase = 'resolution'; s.placer = null;
    s.c = [[u, t], [poison], [decret], [e]];
    s.resolved = [t.id]; s.last = 1; s.current = 1;
    m.act(a, 'cible', { choice: { target: 0 } }); // le Poison élimine T et part : [U, D, E], curseur en 1
    expect(m.state.c.map((p) => p.at(-1)!.id)).toEqual([100, 103, 104]);
    expect(m.state.current).toBe(1);
    m.act(a, 'cible', { choice: { target: 2, to: 0 } }); // le Décret place E en tête et part : [E, U]
    expect(m.state.c.map((p) => p.at(-1)!.id)).toEqual([104, 100]);
    expect(m.state.resolved).not.toContain(100); // U n'est pas résolu à tort
    expect(m.state.phase).toBe('placement'); // plus rien à résoudre : la manche se termine
  });

  it('Décret : deux emplacements qui donnent le même cortège ne sont proposés qu’une fois', () => {
    const m = mk(3);
    const a = m.state.first;
    const inv = (id: number, p: Perso) => [{ id, p, house: 0, owner: a, masked: false, favor: 0 }];
    m.state.c = [inv(1, 'garde'), inv(2, 'decret'), inv(3, 'garde')];
    expect(choices(m.state.c, 1, {})).toEqual([{ target: 0, to: 0 }, { target: 0, to: 2 }, { target: 2, to: 0 }, { target: 2, to: 1 }]);
  });

  it('Espionne sur un invité de son propre joueur : « ne vole rien »', () => {
    const a = { id: 1, p: 'espionne' as Perso, house: 0, owner: 'x', masked: false, favor: 0 };
    const b = { id: 2, p: 'garde' as Perso, house: 1, owner: 'x', masked: false, favor: 0 };
    const log = act({ c: [[a], [b]], scores: { x: 1 }, out: [], ally: () => false }, 0, { target: 1 }, 0);
    expect(log.join()).toContain('ne vole rien');
  });

  it('legalActions = exactement les coups acceptés (parties aléatoires, états cible compris)', () => {
    let sawCible = false;
    for (const [players, seed] of [[3, 'l1'], [3, 'l2'], [2, 'l3'], [4, 'l4']] as const) {
      const m = mk(players, seed);
      let r = 12345 + seed.charCodeAt(1);
      const rnd = (n: number): number => { r = (r * 1103515245 + 12345) % 2147483648; return r % n; };
      for (let step = 0; step < 400 && m.result === undefined; step++) {
        const p = m.active[0]!;
        const acts = rules.legalActions!(m.state, p);
        expect(acts.length).toBeGreaterThan(0);
        for (const q of m.state.seats) if (q !== p) expect(rules.legalActions!(m.state, q)).toEqual([]);
        if (acts[0]!.name === 'cible') sawCible = true;
        // un `poser` hors liste (pile d'une autre maison) est refusé
        for (const card of m.state.hands[p]!) m.state.c.forEach((pile, i) => {
          if (pile.at(-1)!.house === card.house) return;
          const w = { k: 'pile', i };
          expect(acts.some((x) => x.name === 'poser' && JSON.stringify(x.payload) === JSON.stringify({ card: card.id, where: w }))).toBe(false);
          expect(m.tryAct(p, 'poser', { card: card.id, where: w }).ok).toBe(false);
        });
        // chaque coup légal est accepté (rejoué sur une copie)
        for (const a of [acts[0]!, acts[acts.length - 1]!]) {
          const m2 = mk(players, seed);
          for (const l of m.log) m2.act(l.player, l.name, l.payload);
          expect(m2.tryAct(p, a.name, a.payload).ok).toBe(true);
        }
        const pick = acts[rnd(acts.length)]!;
        m.act(p, pick.name, pick.payload);
      }
      expect(m.result).toBeDefined();
    }
    expect(sawCible).toBe(true);
  });
});
