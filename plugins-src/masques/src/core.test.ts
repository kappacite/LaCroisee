import { describe, expect, it } from 'vitest';
import { act, choices, nextToResolve, place, placeOptions, unmask, type Choice, type Cortege, type Invite, type Perso } from './core.ts';

let n = 0;
const inv = (p: Perso, house: number, owner = `p${house}`, masked = false, favor = 0): Invite => ({ id: ++n, p, house, owner, masked, favor });
const noAlly = () => false;
const mk = (c: Cortege, scores: Record<string, number> = {}, ally: (a: number, b: number) => boolean = noAlly) =>
  ({ c, scores: { p0: 0, p1: 0, p2: 0, p3: 0, ...scores }, out: [] as Invite[], ally });
const names = (c: Cortege) => c.map((p) => p.map((v) => v.p).join('/'));

describe('placement', () => {
  it('centre au tout début, puis bouts ; pile sur ses invités dès la manche 2, jamais sur une autre maison', () => {
    expect(placeOptions([], 0, 1)).toEqual([{ k: 'centre' }]);
    const c: Cortege = [[inv('garde', 0)], [inv('poison', 1)]];
    expect(placeOptions(c, 0, 1)).toEqual([{ k: 'gauche' }, { k: 'droite' }]);
    expect(placeOptions(c, 0, 2)).toEqual([{ k: 'gauche' }, { k: 'droite' }, { k: 'pile', i: 0 }]);
    expect(placeOptions(c, 2, 2)).toEqual([{ k: 'gauche' }, { k: 'droite' }]);
    const a = inv('complot', 0), b = inv('decret', 1), d = inv('garde', 0);
    const x: Cortege = [];
    place(x, a, { k: 'centre' }); place(x, b, { k: 'droite' }); place(x, d, { k: 'gauche' });
    place(x, inv('poison', 1), { k: 'pile', i: 2 });
    expect(x.map((p) => p.length)).toEqual([1, 1, 2]);
  });
});

describe('personnages', () => {
  it('Duelliste : premier ou dernier, lui-même compris ; +1 même sur soi', () => {
    const c: Cortege = [[inv('garde', 1)], [inv('duelliste', 0)], [inv('garde', 2)]];
    expect(choices(c, 1, {})).toEqual([{ target: 0 }, { target: 2 }]);
    const s = mk(c);
    act(s, 1, { target: 2 }, 0);
    expect(names(s.c)).toEqual(['garde', 'duelliste']);
    expect(s.scores.p0).toBe(1);
    expect(s.out.map((v) => v.p)).toEqual(['garde']);
    const d: Cortege = [[inv('duelliste', 0)], [inv('garde', 1)]];
    expect(choices(d, 0, {})).toEqual([{ target: 0 }, { target: 1 }]);
    const s2 = mk(d);
    act(s2, 0, { target: 0 }, 0);
    expect(s2.scores.p0).toBe(1);
    expect(names(s2.c)).toEqual(['garde']);
  });

  it('Garde : seulement un voisin ; Espionne : vole 1 au propriétaire d un voisin', () => {
    const c: Cortege = [[inv('duelliste', 1)], [inv('garde', 0)], [inv('espionne', 2)], [inv('poison', 3)]];
    expect(choices(c, 1, {})).toEqual([{ target: 0 }, { target: 2 }]);
    expect(choices(c, 2, { p3: 2 })).toEqual([{ target: 1 }, { target: 3 }]);
    const s = mk(c, { p3: 2 });
    act(s, 2, { target: 3 }, 0);
    expect(s.scores).toMatchObject({ p2: 1, p3: 1 });
    expect(s.c).toHaveLength(4);
    const s2 = mk([[inv('espionne', 2)], [inv('garde', 3)]], { p3: 0 });
    act(s2, 0, { target: 1 }, 0);
    expect(s2.scores).toMatchObject({ p2: 0, p3: 0 });
    const s3 = mk([[inv('espionne', 0, 'p0')], [inv('garde', 2, 'p0')]], { p0: 3 });
    act(s3, 0, { target: 1 }, 0);
    expect(s3.scores.p0).toBe(3);
    const s4 = mk([[inv('garde', 1)], [inv('garde', 0)]]);
    act(s4, 1, { target: 0 }, 0);
    expect(s4.scores.p0).toBe(1);
  });

  it('Prétendant +2 seul démasqué de son nom ; Comtesse +1 +voisins de sa maison', () => {
    const solo = mk([[inv('pretendant', 0)], [inv('pretendant', 1, 'p1', true)]]);
    expect(choices(solo.c, 0, {})).toEqual([{}]);
    act(solo, 0, {}, 0);
    expect(solo.scores.p0).toBe(2);
    const duo = mk([[inv('pretendant', 0)], [inv('pretendant', 1)]]);
    act(duo, 0, {}, 0);
    expect(duo.scores.p0).toBe(0);
    const co = mk([[inv('garde', 0, 'p0', true)], [inv('comtesse', 0)], [inv('garde', 0)], [inv('garde', 2)]]);
    act(co, 1, {}, 0);
    expect(co.scores.p0).toBe(3);
    const al = mk([[inv('garde', 2, 'p0')], [inv('comtesse', 0)]], {}, (a, b) => a % 2 === b % 2);
    act(al, 1, {}, 0);
    expect(al.scores.p0).toBe(1);
  });

  it('Comédien : copie depuis sa place, jamais un Comédien, rien sans voisin démasqué ; copie Complot = Faveur à nouveau', () => {
    const c: Cortege = [[inv('garde', 1, 'p1', true)], [inv('comedien', 0)], [inv('comedien', 2)], [inv('duelliste', 3)]];
    expect(choices(c, 1, {})).toEqual([]);
    expect(choices(c, 2, {})).toEqual([{ copy: 3, target: 0 }, { copy: 3, target: 3 }]);
    const d: Cortege = [[inv('duelliste', 1)], [inv('comedien', 0)], [inv('garde', 2)]];
    expect(choices(d, 1, {})).toEqual([{ copy: 0, target: 0 }, { copy: 0, target: 2 }, { copy: 2, target: 0 }, { copy: 2, target: 2 }]);
    const s = mk(d);
    act(s, 1, { copy: 0, target: 2 }, 0);
    expect(names(s.c)).toEqual(['duelliste', 'comedien']);
    expect(s.scores.p0).toBe(1);
    // Comédien copie le Prétendant : condition sur les Comédiens
    const pr = mk([[inv('pretendant', 1)], [inv('comedien', 0)]]);
    act(pr, 1, { copy: 0 }, 0);
    expect(pr.scores.p0).toBe(2);
    const pr2 = mk([[inv('pretendant', 1)], [inv('comedien', 0)], [inv('comedien', 2)]]);
    act(pr2, 1, { copy: 0 }, 0);
    expect(pr2.scores.p0).toBe(0);
    // Complot copié : Faveur à nouveau puis part
    const cp = mk([[inv('complot', 1)], [inv('comedien', 0, 'p0', false)]], { p0: 3 });
    act(cp, 1, { copy: 0 }, 3);
    expect(cp.scores.p0).toBe(6);
    expect(names(cp.c)).toEqual(['complot']);
    // Traquenard copié : +1 puis part
    const tr = mk([[inv('traquenard', 1)], [inv('comedien', 0)]]);
    act(tr, 1, { copy: 0 }, 0);
    expect(tr.scores.p0).toBe(1);
    expect(tr.c).toHaveLength(1);
  });

  it('Poison peut se viser lui-même ; puis part', () => {
    const c: Cortege = [[inv('garde', 1)], [inv('poison', 0)]];
    expect(choices(c, 1, {})).toEqual([{ target: 0 }, { target: 1 }]);
    const s = mk(c);
    act(s, 1, { target: 1 }, 0);
    expect(s.scores.p0).toBe(1);
    expect(names(s.c)).toEqual(['garde']);
    const t = mk([[inv('garde', 1)], [inv('poison', 0)]]);
    act(t, 1, { target: 0 }, 0);
    expect(t.scores.p0).toBe(1);
    expect(t.c).toHaveLength(0);
    expect(t.out.map((v) => v.p)).toEqual(['garde', 'poison']);
  });

  it('Décret déplace la carte du dessus seule ; la carte dessous redevient active', () => {
    const under = inv('poison', 1);
    const c: Cortege = [[inv('garde', 0)], [under, inv('duelliste', 1)], [inv('decret', 2)]];
    const opts = choices(c, 2, {});
    expect(opts.filter((o) => o.target === 1).map((o) => o.to)).toEqual([0, 1, 2, 3]);
    expect(opts.filter((o) => o.target === 0).map((o) => o.to)).toEqual([0, 1, 2]);
    const s = mk(c);
    act(s, 2, { target: 1, to: 0 }, 0);
    expect(names(s.c)).toEqual(['duelliste', 'garde', 'poison']);
    expect(s.c[2]![0]).toBe(under);
    expect(s.out.map((v) => v.p)).toEqual(['decret']);
    expect(choices([[inv('decret', 0)]], 0, {})).toEqual([]);
  });

  it('Complot : double la Faveur encaissée, puis part ; unmask prend la Faveur', () => {
    const cv = inv('complot', 0, 'p0', true, 2);
    const s = mk([[cv]], { p0: 1 });
    const g = unmask(s, 0);
    expect(g).toBe(2);
    expect(s.scores.p0).toBe(3);
    expect(cv.masked).toBe(false);
    act(s, 0, {}, g);
    expect(s.scores.p0).toBe(5);
    expect(s.c).toHaveLength(0);
  });
});

describe('Traquenard', () => {
  it('masqué éliminé : l attaquant part, +4, rien pour l éliminateur ; démasqué par son maître : +1 et part', () => {
    for (const p of ['duelliste', 'garde', 'poison'] as const) {
      const c: Cortege = [[inv('traquenard', 1, 'p1', true, 2)], [inv(p, 0)]];
      const s = mk(c);
      act(s, 1, { target: 0 }, 0);
      expect(s.scores).toMatchObject({ p0: 0, p1: 4 });
      expect(s.c).toHaveLength(0);
      expect(s.out.map((v) => v.p).sort()).toEqual([p, 'traquenard'].sort());
    }
    const co = mk([[inv('traquenard', 1, 'p1', true)], [inv('comedien', 0)], [inv('duelliste', 2, 'p2')]]);
    act(co, 1, { copy: 2, target: 0 }, 0);
    expect(co.scores).toMatchObject({ p0: 0, p1: 4 });
    expect(names(co.c)).toEqual(['duelliste']);
    // même maison, 3 joueurs et plus
    const same = mk([[inv('traquenard', 0, 'p0', true)], [inv('garde', 0)]]);
    act(same, 1, { target: 0 }, 0);
    expect(same.scores.p0).toBe(4);
    expect(same.c).toHaveLength(0);
    // 2 joueurs : autre maison du même joueur
    const two = mk([[inv('traquenard', 0, 'p0', true)], [inv('garde', 2, 'p0')]], {}, (a, b) => a % 2 === b % 2);
    act(two, 1, { target: 0 }, 0);
    expect(two.scores.p0).toBe(0);
    expect(names(two.c)).toEqual(['garde']);
    expect(two.out.map((v) => v.p)).toEqual(['traquenard']);
    // démasqué par son maître
    const mine = inv('traquenard', 0, 'p0', true, 3);
    const m = mk([[mine]]);
    const g = unmask(m, 0);
    act(m, 0, {}, g);
    expect(g).toBe(0);
    expect(m.scores.p0).toBe(1); // Faveur perdue, +1 seulement
    expect(m.c).toHaveLength(0);
  });
});

describe('nextToResolve', () => {
  it('carte découverte à la même place résolue ensuite ; carte déplacée derrière sautée', () => {
    const a = inv('garde', 0), b = inv('poison', 1), d = inv('decret', 2);
    const c: Cortege = [[a], [b, d]];
    expect(nextToResolve(c, [], 0)).toBe(0);
    expect(nextToResolve(c, [a.id], 0)).toBe(1);
    // d (dessus) part : b est découvert à la même place, résolu ensuite
    c[1]!.pop();
    expect(nextToResolve(c, [a.id, d.id], 1)).toBe(1);
    // résolue : plus rien
    expect(nextToResolve(c, [a.id, d.id, b.id], 1)).toBeNull();
    // carte non résolue déplacée derrière le curseur : sautée ; devant : résolue
    const x = inv('garde', 0), y = inv('garde', 1), z = inv('garde', 2);
    expect(nextToResolve([[x], [y], [z]], [y.id], 1)).toBe(2);
    expect(nextToResolve([[x], [y], [z]], [y.id, z.id], 1)).toBeNull();
    expect(nextToResolve([[x], [y], [z]], [y.id], 0)).toBe(0);
  });
});

it('choices est cohérent avec act : chaque choix s applique sans exception', () => {
  const ps: Perso[] = ['duelliste', 'garde', 'espionne', 'pretendant', 'comtesse', 'comedien', 'poison', 'decret', 'traquenard', 'complot'];
  for (const p of ps) {
    const build = (): Cortege => [[inv('garde', 1)], [inv(p, 0)], [inv('duelliste', 2)], [inv('pretendant', 3)]];
    for (const ch of choices(build(), 1, { p2: 1 }) as Choice[]) {
      const s = mk(build(), { p2: 1 });
      expect(() => act(s, 1, ch, 1)).not.toThrow();
    }
  }
});

describe('journal et copies', () => {
  it('le journal ne nomme jamais une carte masquée (Décret déplaçant une carte masquée)', () => {
    const hidden = inv('poison', 1, 'p1', true, 2);
    const s = mk([[inv('garde', 0)], [hidden], [inv('decret', 2)]]);
    const log = act(s, 2, { target: 1, to: 0 }, 0).join(' | ');
    expect(log).not.toContain('Poison');
    expect(log).toContain('Saphir');
    expect(hidden.masked).toBe(true);
    expect(hidden.favor).toBe(2);
  });

  it('Comédien copie le Décret (to) et l Espionne', () => {
    const c: Cortege = [[inv('garde', 1)], [inv('comedien', 0)], [inv('decret', 2)]];
    expect(choices(c, 1, {}).filter((o) => o.copy === 2 && o.target === 0).map((o) => [o.target, o.to])).toEqual([[0, 0], [0, 1], [0, 2]]);
    const s = mk(c);
    act(s, 1, { copy: 2, target: 0, to: 1 }, 0);
    expect(names(s.c)).toEqual(['garde', 'decret']);
    const e: Cortege = [[inv('espionne', 1)], [inv('comedien', 0, 'p0')], [inv('garde', 2, 'p2')]];
    expect(choices(e, 1, {}).filter((o) => o.copy === 0)).toEqual([{ copy: 0, target: 0 }, { copy: 0, target: 2 }]);
    const t = mk(e, { p2: 2 });
    act(t, 1, { copy: 0, target: 2 }, 0);
    expect(t.scores).toMatchObject({ p0: 1, p2: 1 });
  });
});
