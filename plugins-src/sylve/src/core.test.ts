import { describe, expect, it } from 'vitest';
import { createRandom, seedToRngState } from '@webgames/sdk';
import { FOYERS, GARDIENS, RECRUES } from './cards.ts';
import {
  awaken, lose, onRoll, onTurnStart, recruit, recruitCost, refill, resolve, sacrificeCost, stillOwned, wakeQueue, winners,
  type Owned, type Player, type Table, type Wake,
} from './core.ts';

const rnd = () => createRandom(seedToRngState('sylve')).random;
const id = (name: string): string => [...RECRUES, ...GARDIENS, ...FOYERS].find((c) => c.name === name)!.id;
let n = 0;
const o = (...names: string[]): Owned[] => names.map((name) => ({ uid: ++n, card: id(name) }));
const pl = (x: Partial<Player> = {}): Player => ({ eclats: 0, foyers: [], recrues: [], gardiens: [], main: [], ...x });
const tbl = (p: Record<string, Player>, x: Partial<Table> = {}): Table =>
  ({ seats: Object.keys(p), p, deck: [], discard: [], gDeck: [], clairiere: [], nextUid: 1000, ...x });
const wake = (t: Table, owner: string, name: string): Wake => {
  const q = t.p[owner]!;
  const c = [...q.foyers, ...q.gardiens, ...q.recrues].find((x) => x.card === id(name))!;
  return { owner, uid: c.uid, card: c.card };
};
/** Résout l'effet i ; échoue si un choix manque. */
const run = (t: Table, w: Wake, i = 0, ch: unknown[] = []): string[] => {
  const r = resolve(t, w, i, ch, rnd());
  if ('need' in r) throw new Error(`choix attendu : ${JSON.stringify(r.need)}`);
  return r.log;
};
const ask = (t: Table, w: Wake, i = 0, ch: unknown[] = []) => {
  const before = JSON.stringify(t);
  const r = resolve(t, w, i, ch, rnd());
  expect(JSON.stringify(t)).toBe(before); // un choix manquant ne change rien
  if (!('need' in r)) throw new Error('aucun choix demandé');
  return r.need;
};

describe('file d éveil', () => {
  it('wakeQueue : actif d abord puis horaire ; Gardiens actifs seulement chez l actif ; onlyActive pour le Chêne', () => {
    const t = tbl({
      a: pl({ foyers: o('Foyer des Cendres'), recrues: o('Lapin des fougères', 'Ourse'), gardiens: o('Dame du lac') }),
      b: pl({ foyers: o('Foyer du Vallon'), recrues: o('Bûcheron', 'Veilleur'), gardiens: o('Dame du lac', 'Source claire') }),
      c: pl({ foyers: o('Foyer des Cendres') }),
    });
    const names = (q: Wake[]) => q.map((w) => `${w.owner}:${w.card}`);
    expect(names(wakeQueue(t, 'b', 6, false))).toEqual([
      `b:${id('Dame du lac')}`, `b:${id('Bûcheron')}`, `b:${id('Veilleur')}`,
      `c:${id('Foyer des Cendres')}`, `a:${id('Foyer des Cendres')}`, `a:${id('Lapin des fougères')}`,
    ]);
    expect(names(wakeQueue(t, 'b', 6, true))).toEqual([`b:${id('Dame du lac')}`, `b:${id('Bûcheron')}`, `b:${id('Veilleur')}`]);
    expect(names(wakeQueue(t, 'b', 3, false))).toEqual([`b:${id('Foyer du Vallon')}`]);
  });

  it('carte volée avant son tour : sautée (stillOwned)', () => {
    const t = tbl({
      a: pl({ recrues: o('Lapin des fougères', 'Bûcheron', 'Meunière') }),
      b: pl({ recrues: o('Rôdeur') }),
      c: pl({ recrues: o('Herboriste') }),
    });
    const lapin = wake(t, 'a', 'Lapin des fougères');
    expect(ask(t, wake(t, 'b', 'Rôdeur'))).toEqual({ k: 'recrues', of: ['a'], n: 1 });
    expect(() => run(t, wake(t, 'b', 'Rôdeur'), 0, [[999]])).toThrow();
    run(t, wake(t, 'b', 'Rôdeur'), 0, [[lapin.uid]]);
    expect(stillOwned(t, lapin)).toBe(false);
    expect(t.p.b!.recrues.map((c) => c.card)).toEqual([id('Rôdeur'), id('Lapin des fougères')]);
    expect(stillOwned(t, wake(t, 'b', 'Rôdeur'))).toBe(true);
  });
});

describe('effets', () => {
  it('conditions comptent la carte elle-même, évaluées avant le gain', () => {
    const t = tbl({
      a: pl({ eclats: 3, recrues: o('Veilleur', 'Herboriste', 'Blaireau', 'Guérisseur') }),
      b: pl({ recrues: o('Veilleur', 'Loup gris', 'Lapin des fougères') }),
    });
    run(t, wake(t, 'a', 'Blaireau')); // 3 Éclats ou moins avant le gain
    expect(t.p.a!.eclats).toBe(5);
    run(t, wake(t, 'a', 'Blaireau'));
    expect(t.p.a!.eclats).toBe(5);
    run(t, wake(t, 'a', 'Veilleur')); // Veilleur + Herboriste + Guérisseur
    expect(t.p.a!.eclats).toBe(7);
    run(t, wake(t, 'b', 'Veilleur')); // seul : 1 recrue de l'Aube
    expect(t.p.b!.eclats).toBe(0);
    run(t, wake(t, 'a', 'Guérisseur'), 1); // aucune recrue du Crépuscule
    expect(t.p.a!.eclats).toBe(8);
    run(t, wake(t, 'b', 'Loup gris'), 0, ['stock']); // 2 Bêtes avec lui-même
    expect(t.p.b!.eclats).toBe(1);
  });

  it('parCarte et autresAvec', () => {
    const t = tbl({
      a: pl({ recrues: o('Écureuil prévoyant', 'Ourse', 'Lapin des fougères', 'Hérisson', "Porteur d'aube") }),
      b: pl({ recrues: o('Herboriste') }),
      c: pl({ recrues: o('Rôdeur') }),
    });
    run(t, wake(t, 'a', 'Écureuil prévoyant'));
    expect(t.p.a!.eclats).toBe(3);
    run(t, wake(t, 'a', "Porteur d'aube"), 1);
    expect([t.p.a!.eclats, t.p.b!.eclats, t.p.c!.eclats]).toEqual([3, 1, 0]);
  });

  it('vol : joueur à 0 non proposé ; stock toujours ; Loup alpha +1 à la même source', () => {
    const t = tbl({ a: pl({ eclats: 0 }), b: pl({ recrues: o('Chapardeuse') }), c: pl({ eclats: 4 }) });
    const w = wake(t, 'b', 'Chapardeuse');
    expect(ask(t, w)).toEqual({ k: 'joueur', options: ['c', 'stock'] });
    expect(() => run(t, w, 0, ['a'])).toThrow();
    run(t, w, 0, ['c']);
    expect([t.p.b!.eclats, t.p.c!.eclats]).toEqual([1, 3]);
    t.p.b!.gardiens.push(...o('Loup alpha', "Lynx d'argent"));
    run(t, w, 0, ['c']);
    expect([t.p.b!.eclats, t.p.c!.eclats]).toEqual([3, 1]);
    run(t, wake(t, 'b', "Lynx d'argent"), 0, ['c']); // 3 demandés, 1 disponible
    expect([t.p.b!.eclats, t.p.c!.eclats]).toEqual([4, 0]);
    run(t, w); // plus personne : stock seul, sans choix
    expect(t.p.b!.eclats).toBe(6);
    // Braconnier : victimes fixées au début, Loup alpha par victime
    const u = tbl({ a: pl({ eclats: 3 }), b: pl({ eclats: 2, recrues: o('Braconnier'), gardiens: o('Loup alpha') }), c: pl({ eclats: 5 }) });
    run(u, wake(u, 'b', 'Braconnier'));
    expect([u.p.a!.eclats, u.p.b!.eclats, u.p.c!.eclats]).toEqual([1, 6, 3]);
  });

  it('Source claire bloque vols, Sorcière, défausses', () => {
    const t = tbl({
      a: pl({ eclats: 6, recrues: o('Lapin des fougères'), gardiens: o('Ours des cavernes', 'Héron cendré') }),
      b: pl({ eclats: 1, recrues: o('Chapardeuse', 'Sorcière des ronces', 'Envoûteuse', 'Rôdeur', 'Larron des ombres', 'Hibou querelleur') }),
      c: pl({ eclats: 6, recrues: o('Ourse', 'Hérisson', 'Bûcheron'), gardiens: o('Source claire', 'Héron cendré') }),
    });
    expect(ask(t, wake(t, 'b', 'Chapardeuse'))).toEqual({ k: 'joueur', options: ['a', 'stock'] });
    run(t, wake(t, 'b', 'Sorcière des ronces'));
    expect([t.p.a!.eclats, t.p.b!.eclats, t.p.c!.eclats]).toEqual([5, 2, 6]);
    run(t, wake(t, 'b', 'Rôdeur')); // c protégé, a n'a qu'1 recrue → rien
    expect(t.p.c!.recrues).toHaveLength(3);
    // Hibou : la seule recrue adverse non protégée est celle de a
    expect(ask(t, wake(t, 'b', 'Hibou querelleur'))).toEqual({ k: 'oui' });
    run(t, wake(t, 'b', 'Hibou querelleur'), 0, [true]);
    expect(t.p.a!.recrues).toHaveLength(0);
    expect(t.p.b!.recrues.some((c) => c.card === id('Hibou querelleur'))).toBe(false);
    run(t, wake(t, 'b', 'Envoûteuse')); // plus aucune cible
    expect(t.p.c!.recrues).toHaveLength(3);
    // Larron : seul a est volable
    t.gDeck = [id('Grand cerf')];
    const ours = t.p.a!.gardiens[0]!.uid;
    expect(ask(t, wake(t, 'b', 'Larron des ombres'))).toEqual({ k: 'gardien', of: ['a'] });
    run(t, wake(t, 'b', 'Larron des ombres'), 0, [ours]);
    expect(t.p.b!.gardiens.map((g) => g.uid)).toEqual([ours]);
    expect(t.p.a!.main).toEqual([id('Grand cerf')]);
  });

  it('options : refus = rien ; Tisseuse en trois choix ; Sanglier ; Hibou jusqu à 2', () => {
    const t = tbl({
      a: pl({ eclats: 3, recrues: o('Ourse', 'Hérisson', 'Bûcheron') }),
      b: pl({ recrues: o("Tisseuse d'ombre", 'Herboriste', 'Vieux sanglier', 'Hibou querelleur') }),
    });
    const tis = wake(t, 'b', "Tisseuse d'ombre");
    expect(ask(t, tis)).toEqual({ k: 'oui' });
    run(t, tis, 0, [false]);
    expect(t.p.b!.recrues).toHaveLength(4);
    expect(ask(t, tis, 0, [true])).toEqual({ k: 'propre', what: 'recrue' });
    const herbo = t.p.b!.recrues[1]!.uid;
    expect(ask(t, tis, 0, [true, herbo])).toEqual({ k: 'joueur', options: ['a', 'stock'] });
    run(t, tis, 0, [true, herbo, 'a']);
    expect([t.p.a!.eclats, t.p.b!.eclats]).toEqual([1, 2]);
    expect(t.discard).toEqual([id('Herboriste')]);
    // Sanglier : 2 Bêtes (Sanglier, Hibou) → choix
    const sang = wake(t, 'b', 'Vieux sanglier');
    expect(ask(t, sang, 0, [true])).toEqual({ k: 'propre', what: 'bete' });
    expect(() => run(t, sang, 0, [true, tis.uid])).toThrow(); // pas une Bête
    run(t, sang, 0, [true, sang.uid]);
    expect(t.p.b!.eclats).toBe(8);
    expect(stillOwned(t, sang)).toBe(false);
    // Hibou : 3 recrues adverses → choisir jusqu'à 2
    const hib = wake(t, 'b', 'Hibou querelleur');
    expect(ask(t, hib, 0, [true])).toEqual({ k: 'recrues', of: ['a'], n: 2 });
    expect(() => run(t, hib, 0, [true, [1, 2, 3]])).toThrow();
    run(t, hib, 0, [true, [t.p.a!.recrues[0]!.uid]]);
    expect(t.p.a!.recrues).toHaveLength(2);
    expect(stillOwned(t, hib)).toBe(false);
  });

  it('clairière et cueillette', () => {
    const t = tbl({ a: pl({ recrues: o('Corbeau', 'Colporteur', 'Cueilleuse'), eclats: 1 }), b: pl() },
      { clairiere: [id('Ourse'), id('Hérisson')], deck: [id('Herboriste'), id('Ourse')] });
    expect(ask(t, wake(t, 'a', 'Corbeau'))).toEqual({ k: 'clairiere' });
    run(t, wake(t, 'a', 'Corbeau'), 0, [1]);
    expect(t.clairiere).toEqual([id('Ourse')]);
    run(t, wake(t, 'a', 'Colporteur')); // 1 Éclat : ne peut pas payer
    expect(t.p.a!.eclats).toBe(1);
    t.p.a!.eclats = 2;
    expect(ask(t, wake(t, 'a', 'Colporteur'))).toEqual({ k: 'oui' });
    run(t, wake(t, 'a', 'Colporteur'), 0, [true]); // une seule carte : prise directement
    expect([t.p.a!.eclats, t.clairiere.length, t.p.a!.recrues.length]).toEqual([0, 0, 5]);
    run(t, wake(t, 'a', 'Cueilleuse')); // Herboriste : reste
    expect(t.deck).toEqual([id('Herboriste'), id('Ourse')]);
    t.deck.shift();
    run(t, wake(t, 'a', 'Cueilleuse'));
    expect(t.deck).toEqual([]);
    expect(t.p.a!.recrues.at(-1)!.card).toBe(id('Ourse'));
  });

  it('Gel des cimes : Foyer adverse jamais négatif ; Mère des abeilles', () => {
    const t = tbl({
      a: pl({ foyers: o('Foyer des Cendres'), gardiens: o('Gel des cimes') }),
      b: pl({ foyers: o('Foyer des Cendres', 'Foyer de la Source'), eclats: 5 }),
    });
    run(t, wake(t, 'b', 'Foyer des Cendres'));
    expect(t.p.b!.eclats).toBe(5);
    run(t, wake(t, 'a', 'Foyer des Cendres'));
    expect(t.p.a!.eclats).toBe(1);
    t.p.b!.gardiens.push(...o('Mère des abeilles'));
    run(t, wake(t, 'b', 'Foyer des Cendres'));
    expect(t.p.b!.eclats).toBe(6);
    t.p.a!.gardiens.push(...o('Mère des abeilles'));
    run(t, wake(t, 'a', 'Foyer des Cendres'));
    expect(t.p.a!.eclats).toBe(3);
  });

  it('Pierre levée et Tisserande d étoiles', () => {
    const t = tbl({ a: pl({ gardiens: o('Pierre levée') }), b: pl({ gardiens: o("Tisserande d'étoiles") }) });
    onRoll(t, 6);
    expect(t.p.a!.eclats).toBe(0);
    expect(onRoll(t, 7)).toHaveLength(1);
    expect(t.p.a!.eclats).toBe(1);
    onTurnStart(t, 'a');
    onTurnStart(t, 'b');
    expect([t.p.a!.eclats, t.p.b!.eclats]).toEqual([1, 1]);
  });
});

describe('actions et auras', () => {
  it('coûts : Lanterne 2 ; Saule +1 ; Tortue −1 ; jamais < 1', () => {
    const t = tbl({ a: pl({ gardiens: o('Lanterne des fées', 'Saule pleureur') }), b: pl(), c: pl({ gardiens: o('Vieille tortue') }) });
    expect([recruitCost(t, 'a'), recruitCost(t, 'b')]).toEqual([2, 3]);
    expect([sacrificeCost(t, 'a'), sacrificeCost(t, 'b'), sacrificeCost(t, 'c')]).toEqual([3, 4, 3]);
    t.p.a!.gardiens = o('Vieille tortue');
    expect(sacrificeCost(t, 'a')).toBe(2);
    expect(sacrificeCost(t, 'c')).toBe(2);
  });

  it('recruter et éveiller', () => {
    const t = tbl({ a: pl({ eclats: 2, recrues: o('Ourse', 'Hérisson', 'Bûcheron', 'Meunière'), main: [id('Héron cendré')] }), b: pl() },
      { clairiere: [id('Ourse'), id('Hérisson')] });
    expect(() => recruit(t, 'a', 0)).toThrow('Il te faut 3 Éclats pour recruter.');
    t.p.a!.eclats = 3;
    expect(() => recruit(t, 'a', 5)).toThrow();
    recruit(t, 'a', 1);
    expect([t.p.a!.eclats, t.clairiere, t.p.a!.recrues.at(-1)!.card]).toEqual([0, [id('Ourse')], id('Hérisson')]);
    const u = t.p.a!.recrues.map((c) => c.uid);
    expect(() => awaken(t, 'a', id('Héron cendré'), [u[0]!, u[1]!])).toThrow();
    expect(() => awaken(t, 'a', id('Héron cendré'), [u[0]!, u[0]!, u[1]!])).toThrow();
    expect(() => awaken(t, 'a', id('Ours des cavernes'), [u[0]!, u[1]!, u[2]!])).toThrow();
    const log = awaken(t, 'a', id('Héron cendré'), [u[0]!, u[1]!, u[2]!]);
    expect(log.join()).toContain('Héron cendré');
    expect([t.p.a!.main, t.p.a!.gardiens.map((g) => g.card), t.p.a!.recrues.length, t.discard.length]).toEqual([[], [id('Héron cendré')], 2, 3]);
  });

  it('Roi des corbeaux : +1 quand un autre recrute, pas pour Colporteur/Corbeau', () => {
    const t = tbl({ a: pl({ eclats: 3, gardiens: o('Roi des corbeaux') }), b: pl({ eclats: 5, recrues: o('Colporteur', 'Corbeau') }) },
      { clairiere: [id('Ourse'), id('Ourse'), id('Ourse'), id('Ourse')] });
    recruit(t, 'b', 0);
    expect([t.p.a!.eclats, t.p.b!.eclats]).toEqual([4, 2]);
    recruit(t, 'a', 0);
    expect(t.p.a!.eclats).toBe(1);
    run(t, wake(t, 'b', 'Colporteur'), 0, [true, 0]);
    run(t, wake(t, 'b', 'Corbeau')); // dernière carte : sans choix
    expect([t.p.a!.eclats, t.p.b!.eclats]).toEqual([1, 0]);
  });

  it('perdre un Gardien pioche un remplaçant ; pioche vide → rien', () => {
    const t = tbl({ a: pl({ gardiens: o('Héron cendré', 'Grand cerf') }) }, { gDeck: [id('Ours des cavernes')] });
    lose(t, 'a', t.p.a!.gardiens[0]!.uid);
    expect([t.p.a!.gardiens.length, t.p.a!.main, t.gDeck]).toEqual([1, [id('Ours des cavernes')], []]);
    lose(t, 'a', t.p.a!.gardiens[0]!.uid);
    expect([t.p.a!.gardiens.length, t.p.a!.main.length]).toEqual([0, 1]);
  });

  it('winners : 3 Gardiens et 10 Éclats, ordre respecté', () => {
    const g3 = () => o('Héron cendré', 'Grand cerf', 'Source claire');
    const t = tbl({ a: pl({ eclats: 10, gardiens: g3() }), b: pl({ eclats: 9, gardiens: g3() }), c: pl({ eclats: 12, gardiens: g3() }), d: pl({ eclats: 20 }) });
    expect(winners(t, ['b', 'c', 'd', 'a'])).toEqual(['c', 'a']);
  });

  it('refill reforme la pioche depuis la défausse', () => {
    const t = tbl({ a: pl() }, { clairiere: [id('Ourse')], deck: [id('Hérisson')], discard: [id('Lapin des fougères'), id('Bûcheron')] });
    refill(t, rnd());
    expect(t.clairiere).toHaveLength(4);
    expect([t.deck, t.discard]).toEqual([[], []]);
    expect(t.clairiere.slice(0, 2)).toEqual([id('Ourse'), id('Hérisson')]);
  });

  it('log : joueurs en @{id}, jamais le Gardien pioché', () => {
    const t = tbl({ a: pl({ gardiens: o('Héron cendré') }), b: pl({ recrues: o('Larron des ombres') }) }, { gDeck: [id('Loup alpha')] });
    const t2 = tbl({ a: pl({ gardiens: o('Héron cendré', 'Grand cerf') }), b: pl({ recrues: o('Larron des ombres') }) }, { gDeck: [id('Loup alpha')] });
    expect(run(t, wake(t, 'b', 'Larron des ombres'))).toEqual(['@{b} — Larron des ombres : personne à qui voler un Gardien.']);
    const log = run(t2, wake(t2, 'b', 'Larron des ombres'), 0, [t2.p.a!.gardiens[1]!.uid]).join(' ');
    expect(log).toContain('@{a}');
    expect(log).not.toContain('Loup alpha');
  });
});

describe('fix round 1', () => {
  const source = (eclats: number, abeilles = false) => {
    const t = tbl({ a: pl({ eclats, foyers: o('Foyer de la Source'), gardiens: abeilles ? o('Mère des abeilles') : [] }), b: pl() });
    const w = wake(t, 'a', 'Foyer de la Source');
    run(t, w, 0);
    run(t, w, 1);
    return t.p.a!.eclats - eclats;
  };
  it('Foyer de la Source : condition évaluée avant son propre gain', () => {
    expect([source(3), source(4), source(3, true)]).toEqual([2, 1, 3]);
  });
  it('index d effet hors limites et uid inconnu : erreurs claires', () => {
    const t = tbl({ a: pl({ recrues: o('Lapin des fougères') }), b: pl() });
    expect(() => run(t, wake(t, 'a', 'Lapin des fougères'), 1)).toThrow('effet');
    expect(() => lose(t, 'a', 424242)).toThrow('introuvable');
  });
});
