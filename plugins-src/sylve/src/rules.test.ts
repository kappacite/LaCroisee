import { describe, expect, it } from 'vitest';
import { applyAction, deterministic } from '@webgames/sdk';
import { createTestMatch } from '@webgames/sdk/testing';
import rules from './rules.ts';
import type { State, View } from './rules.ts';
import { FOYERS, GARDIENS, RECRUES } from './cards.ts';

type M = ReturnType<typeof createTestMatch<State, View>>;
const mk = (players = 3, seed = 'test'): M => createTestMatch(rules, { players, seed });
const err = (res: { ok: boolean; error?: { message: string } }): string => (res.ok ? 'OK' : res.error!.message);
const id = (name: string): string => [...RECRUES, ...GARDIENS, ...FOYERS].find((c) => c.name === name)!.id;
const give = (m: M, p: string, field: 'recrues' | 'gardiens' | 'foyers', ...names: string[]) =>
  m.state.t.p[p]![field].push(...names.map((n) => ({ uid: m.state.t.nextUid++, card: id(n) })));
/** Table nue : plus aucun Foyer, aucune recrue, aucun Gardien éveillé. */
const bare = (m: M) => { for (const p of m.state.t.seats) Object.assign(m.state.t.p[p]!, { recrues: [], gardiens: [], foyers: [] }); };
const after = (m: M, p: string) => m.state.t.seats[(m.state.t.seats.indexOf(p) + 1) % m.state.t.seats.length]!;
/** Une partie dont le premier lancer fait `total` (les dés ne dépendent que de la graine). */
function rolling(players: number, total: number): M {
  for (let i = 0; i < 500; i++) {
    const m = mk(players, `r${i}`);
    const r = deterministic(() => applyAction(rules, m.match, m.state.turn, { name: 'lancer', payload: {} }));
    if (r.ok && r.match.game.dice![0] + r.match.game.dice![1] === total) return m;
  }
  throw new Error(`aucune graine ne donne ${total}`);
}

describe('sylve rules', () => {
  it('mise en place : 5 Éclats, 1 Foyer (2 à deux joueurs), 3 Gardiens, clairière de 5', () => {
    const m = mk(3);
    const t = m.state.t;
    for (const p of t.seats) {
      expect(t.p[p]).toMatchObject({ eclats: 5, recrues: [], gardiens: [] });
      expect(t.p[p]!.foyers).toHaveLength(1);
      expect(t.p[p]!.main).toHaveLength(3);
    }
    expect(t.clairiere).toHaveLength(5);
    expect(t.deck).toHaveLength(95);
    expect(t.gDeck).toHaveLength(11);
    expect(m.active).toEqual([m.state.turn]);
    const t2 = mk(2).state.t;
    const foyers = t2.seats.flatMap((p) => t2.p[p]!.foyers.map((f) => f.card));
    expect(foyers).toHaveLength(4);
    expect(new Set(foyers).size).toBe(4);
  });

  it('lancer éveille les cartes du total ; la Chapardeuse adverse demande un choix à son propriétaire', () => {
    const m = rolling(3, 7);
    bare(m);
    const x = m.state.turn, y = after(m, x), z = after(m, y);
    give(m, y, 'recrues', 'Chapardeuse');
    give(m, x, 'recrues', 'Lapin des fougères');
    m.act(x, 'lancer', {});
    expect(m.active).toEqual([y]);
    expect(m.state.pending).toEqual({ who: y, need: { k: 'joueur', options: [z, x, 'stock'] } });
    expect(m.view(x).view.pending?.who).toBe(y);
    expect(err(m.tryAct(y, 'choisir', { choice: y }))).toBe('Ce choix n’est pas possible.');
    expect(err(m.tryAct(y, 'finir', {}))).toBe('Un choix est en attente.');
    const before = m.state.t.p[x]!.eclats;
    m.act(y, 'choisir', { choice: x });
    expect(m.state.t.p[x]!.eclats).toBe(before - 1);
    expect(m.state.t.p[y]!.eclats).toBe(6);
    expect(m.state.pending).toBeNull();
    expect(m.state.queue).toEqual([]);
    expect(m.active).toEqual([x]);
    expect(m.state.log.some((l) => l.includes('Chapardeuse') && l.includes(`@{${x}}`))).toBe(true);
  });

  it('une carte de la file perdue avant son tour est sautée', () => {
    const m = rolling(3, 7);
    bare(m);
    const x = m.state.turn, y = after(m, x);
    give(m, x, 'recrues', 'Chapardeuse');
    give(m, y, 'recrues', 'Chapardeuse');
    m.act(x, 'lancer', {});
    expect(m.state.pending?.who).toBe(x);
    m.state.t.p[y]!.recrues = []; // volée/défaussée entre-temps
    m.act(x, 'choisir', { choice: 'stock' });
    expect(m.state.pending).toBeNull();
    expect(m.state.log.at(-1)).toContain('n’est plus en jeu');
  });

  it('recruter et éveiller une fois chacun, dans l ordre voulu ; finir refusé avant le lancer', () => {
    const m = mk(3);
    bare(m);
    const x = m.state.turn, y = after(m, x);
    m.state.t.p[x]!.eclats = 2;
    expect(err(m.tryAct(x, 'recruter', { slot: 0 }))).toBe('Il te faut 3 Éclats pour recruter.');
    m.state.t.p[x]!.eclats = 9;
    expect(err(m.tryAct(x, 'finir', {}))).toBe('Lance d’abord les dés.');
    expect(err(m.tryAct(y, 'lancer', {}))).toContain('not active');
    give(m, x, 'recrues', 'Bûcheron', 'Meunière', 'Ourse');
    const sac = m.state.t.p[x]!.recrues.map((c) => c.uid);
    const g = m.state.t.p[x]!.main[0]!;
    expect(err(m.tryAct(x, 'eveiller', { gardien: g, sacrifices: sac.slice(0, 2) }))).toBe('Défausse 3 de tes recrues pour éveiller un Gardien.');
    m.act(x, 'eveiller', { gardien: g, sacrifices: sac });
    expect(m.state.t.p[x]!.gardiens.map((c) => c.card)).toEqual([g]);
    expect(err(m.tryAct(x, 'eveiller', { gardien: m.state.t.p[x]!.main[0]!, sacrifices: [] }))).toBe('Tu as déjà éveillé un Gardien ce tour-ci.');
    const card = m.state.t.clairiere[2]!;
    m.act(x, 'recruter', { slot: 2 });
    expect(m.state.t.p[x]!.recrues.map((c) => c.card)).toEqual([card]);
    expect(m.state.t.clairiere).toHaveLength(4);
    expect(err(m.tryAct(x, 'recruter', { slot: 0 }))).toBe('Tu as déjà recruté ce tour-ci.');
    m.state.t.p[x]!.recrues = [];
    m.act(x, 'lancer', {});
    expect(err(m.tryAct(x, 'lancer', {}))).toBe('Tu as déjà lancé les dés.');
    while (m.state.pending) m.act(m.state.pending.who, 'choisir', { choice: rules.legalActions!(m.state, m.state.pending.who)[0]!.payload });
    m.act(x, 'finir', {});
    expect(m.state.t.clairiere).toHaveLength(5);
    expect(m.state.turn).toBe(y);
    expect(m.active).toEqual([y]);
    expect(m.state).toMatchObject({ rolled: false, recruited: false, awoke: false, onlyActive: false });
  });

  it('Chêne ancien : le joueur rejoue, seules ses cartes s éveillent', () => {
    const m = rolling(3, 12);
    bare(m);
    const x = m.state.turn, y = after(m, x), z = after(m, y);
    give(m, x, 'gardiens', 'Chêne ancien');
    for (const p of [y, z]) { give(m, p, 'foyers', ...FOYERS.map((f) => f.name)); give(m, p, 'recrues', 'Ourse'); }
    m.act(x, 'lancer', {});
    expect(m.state.replays).toBe(1);
    m.act(x, 'finir', {});
    expect(m.state.turn).toBe(x);
    expect(m.state.onlyActive).toBe(true);
    expect(m.active).toEqual([x]);
    const n = m.state.log.length;
    m.act(x, 'lancer', {});
    const lines = m.state.log.slice(n);
    expect(lines.some((l) => l.includes(`@{${y}}`) || l.includes(`@{${z}}`))).toBe(false);
    while (m.state.replays) { m.act(x, 'finir', {}); m.act(x, 'lancer', {}); } // 12 encore : nouveau tour bonus
    m.act(x, 'finir', {});
    expect(m.state.turn).toBe(y);
    expect(m.state.onlyActive).toBe(false);
  });

  it('victoire pendant le tour d un autre', () => {
    const m = rolling(3, 7);
    bare(m);
    const x = m.state.turn, y = after(m, x);
    give(m, y, 'recrues', 'Chapardeuse');
    give(m, y, 'gardiens', 'Vieille tortue', 'Lanterne des fées', 'Saule pleureur');
    m.state.t.p[y]!.eclats = 9;
    m.act(x, 'lancer', {});
    expect(m.result).toBeUndefined();
    m.act(y, 'choisir', { choice: 'stock' });
    expect(m.result?.winners).toEqual([y]);
    expect(m.active).toEqual([]);
    expect(rules.legalActions!(m.state, x)).toEqual([]);
  });

  it('la vue ne montre pas la main de Gardiens des autres', () => {
    const m = mk(3);
    const x = m.state.turn, y = after(m, x);
    const v = m.view(y).view;
    expect(v.main).toEqual(m.state.t.p[y]!.main);
    expect(v.players[x]!.mainCount).toBe(3);
    const json = JSON.stringify(v);
    for (const g of m.state.t.p[x]!.main) expect(json).not.toContain(`"${g}"`);
    for (const g of m.state.t.gDeck) expect(json).not.toContain(`"${g}"`);
    expect(v).not.toHaveProperty('deck');
    expect(v.deckCount).toBe(95);
    expect(v.gDeckCount).toBe(11);
    expect(v.recruitCost).toBe(3);
    expect(v.sacrificeCost).toBe(3);
  });

  it('legalActions = exactement les coups acceptés', () => {
    let sawChoice = false;
    for (const [players, seed] of [[3, 'l1'], [2, 'l2'], [4, 'l3'], [5, 'l4']] as const) {
      const m = mk(players, seed);
      let r = 7 + seed.charCodeAt(1);
      const rnd = (n: number): number => { r = (r * 1103515245 + 12345) % 2147483648; return r % n; };
      for (let step = 0; step < 300 && m.result === undefined; step++) {
        const s = m.state, p = m.active[0]!;
        const legal = rules.legalActions!(s, p);
        for (const q of s.t.seats) if (q !== p) expect(rules.legalActions!(s, q)).toEqual([]);
        const me = s.t.p[p]!, uids = me.recrues.map((c) => c.uid).sort((a, b) => a - b);
        const cands: { name: string; payload: unknown }[] = [{ name: 'lancer', payload: {} }, { name: 'finir', payload: {} }];
        for (let slot = -1; slot <= 5; slot++) cands.push({ name: 'recruter', payload: { slot } });
        for (const gardien of [...me.main, 'inconnu']) {
          cands.push({ name: 'eveiller', payload: { gardien, sacrifices: uids.slice(0, 3) } }, { name: 'eveiller', payload: { gardien, sacrifices: uids.slice(0, 2) } });
        }
        const all = s.t.seats.flatMap((q) => [...s.t.p[q]!.recrues, ...s.t.p[q]!.gardiens].map((c) => c.uid)).sort((a, b) => a - b);
        for (const choice of [...s.t.seats, 'stock', true, false, 0, 1, 4, 9, ...all, ...all.map((u) => [u]), all.slice(0, 2)]) cands.push({ name: 'choisir', payload: { choice } });
        if (s.pending) sawChoice = true;
        const key = (a: { name: string; payload: unknown }) => JSON.stringify([a.name, a.payload]);
        const legalKeys = new Set(legal.map(key));
        for (const c of cands) {
          const ok = deterministic(() => applyAction(rules, m.match, p, c)).ok;
          expect([key(c), ok]).toEqual([key(c), legalKeys.has(key(c))]);
        }
        for (const a of legal) expect(deterministic(() => applyAction(rules, m.match, p, a)).ok).toBe(true);
        // pousse vers recruter/éveiller pour couvrir ces coups
        const pick = legal.find((a) => a.name === 'eveiller') ?? legal.find((a) => a.name === 'recruter') ?? legal[rnd(legal.length)]!;
        m.act(p, pick.name, pick.payload);
      }
    }
    expect(sawChoice).toBe(true);
  });
});
