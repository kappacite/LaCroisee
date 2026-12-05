import { describe, expect, it } from 'vitest';
import { createTestMatch } from '@webgames/sdk/testing';
import { applyAction, createMatch, deterministic, type ActionIntent, type GameDefinition } from '@webgames/sdk';
import rules from './rules.ts';
import type { State, View } from './rules.ts';
import { cardName, deck, type Card } from './core.ts';

type M = ReturnType<typeof createTestMatch<State, View>>;
const C = (s: Card['s'], v: number): Card => ({ s, v });

const start = (n: number, players = 3, seed = 'test'): M => {
  const m = createTestMatch(rules, { players, seed });
  m.state.won = Array.from({ length: n - 1 }, (_, i) => i + 1);
  m.act('0', 'partir', { mission: n });
  return m;
};
const r = (m: M) => m.state.round!;
const view = (m: M, p: string) => m.view(p).view;

function draftAll(m: M): void {
  while (m.state.phase === 'repartition') {
    const contract = r(m).contracts.findIndex((c) => c.owner === null);
    const t = r(m).turn!;
    if (t === 'fantome') m.act(r(m).chef, 'prendre', { contract, pourFantome: true });
    else m.act(t, 'prendre', { contract });
  }
}
const err = (res: { ok: boolean; error?: { message: string } }): string => (res.ok ? 'OK' : res.error!.message);
const others = (m: M, p: string) => r(m).seats.filter((x) => x !== p && x !== 'fantome');

describe('rules', () => {
  it('seule l étape 1 est débloquée ; partir incrémente les tentatives', () => {
    const m = createTestMatch(rules, { players: 3 });
    expect(view(m, '0').unlocked).toEqual([1]);
    expect(err(m.tryAct('0', 'partir', { mission: 2 }))).toBe('Cette étape n’est pas débloquée.');
    m.act('1', 'partir', { mission: 1 });
    expect(m.state.attempts).toEqual({ '1': 1 });
    expect(m.state.phase).toBe('repartition');
    expect(r(m).contracts).toHaveLength(1);
    expect(view(m, '0').mission).toBe(1);
  });

  it('le chef choisit le premier contrat, puis sens horaire ; à 2 j le chef prend pour le fantôme', () => {
    const m = start(4);
    const { seats, chef } = r(m);
    expect(m.active).toEqual([chef]);
    const order = [0, 1, 2].map((k) => seats[(seats.indexOf(chef) + k) % 3]!);
    for (const [i, p] of order.entries()) {
      expect(r(m).turn).toBe(p);
      for (const q of others(m, p)) expect(m.tryAct(q, 'prendre', { contract: i }).ok).toBe(false);
      m.act(p, 'prendre', { contract: i });
      expect(r(m).contracts[i]!.owner).toBe(p);
    }
    expect(m.state.phase).toBe('plis');
    expect(r(m).trick!.leader).toBe(chef);

    const m2 = start(4, 2);
    expect(r(m2).seats).toHaveLength(3);
    expect(r(m2).seats[2]).toBe('fantome');
    const ch = r(m2).chef;
    while (m2.state.phase === 'repartition') {
      const t = r(m2).turn!;
      const contract = r(m2).contracts.findIndex((c) => c.owner === null);
      if (t === 'fantome') {
        expect(err(m2.tryAct(ch, 'prendre', { contract }))).not.toBe('OK');
        m2.act(ch, 'prendre', { contract, pourFantome: true });
      } else {
        expect(m2.tryAct(t, 'prendre', { contract, pourFantome: true }).ok).toBe(false);
        m2.act(t, 'prendre', { contract });
      }
    }
    expect(r(m2).contracts.map((c) => c.owner)).toContain('fantome');
  });

  it('étape 19 : le chef est sauté à la répartition', () => {
    const m = start(19);
    const { seats, chef } = r(m);
    expect(r(m).turn).toBe(seats[(seats.indexOf(chef) + 1) % 3]);
    draftAll(m);
    expect(r(m).contracts.every((c) => c.owner !== chef)).toBe(true);
  });

  it('désignation : souffrant ≠ chef, sauté à la répartition ; porteur libre (fantôme compris)', () => {
    const m = start(6);
    const chef = r(m).chef;
    const [a] = others(m, chef) as [string];
    expect(m.state.phase).toBe('designation');
    expect(m.active).toEqual([chef]);
    expect(m.tryAct(chef, 'designer', { role: 'souffrant', seat: chef }).ok).toBe(false);
    expect(m.tryAct(chef, 'designer', { role: 'porteur', seat: a }).ok).toBe(false);
    m.act(chef, 'designer', { role: 'souffrant', seat: a });
    expect(view(m, a).log.at(-1)).toBe(`@{${a}} est désigné voyageur souffrant.`);
    draftAll(m);
    expect(r(m).contracts.every((c) => c.owner !== a)).toBe(true);

    const p = start(24, 2);
    p.act(r(p).chef, 'designer', { role: 'porteur', seat: 'fantome' });
    expect(p.state.phase).toBe('repartition');
    expect(view(p, '0').porteur).toBe('fantome');
    expect(view(p, '0').log.at(-1)).toBe('Fantôme doit remporter le premier et le dernier pli.');
  });

  it('décision du chef : proposer → réponses → attribuer ; attribuer avant toutes les réponses est refusé', () => {
    const m = start(12);
    const chef = r(m).chef;
    const [a, b] = others(m, chef) as [string, string];
    expect(m.active).toEqual([chef]);
    expect(m.tryAct(chef, 'prendre', { contract: 0 }).ok).toBe(false);
    m.act(chef, 'proposer', { contract: 0 });
    expect(m.tryAct(chef, 'proposer', { contract: 1 }).ok).toBe(false);
    expect(m.tryAct(chef, 'attribuer', { contract: 0, seat: a }).ok).toBe(false);
    m.act(a, 'repondre', { oui: true });
    expect(m.tryAct(a, 'repondre', { oui: false }).ok).toBe(false);
    expect(m.tryAct(chef, 'attribuer', { contract: 0, seat: a }).ok).toBe(false); // chef inactif tant que tous n'ont pas répondu
    m.act(b, 'repondre', { oui: false });
    expect(view(m, chef).draft).toEqual({ turn: null, offer: 0, answers: { [a]: true, [b]: false } });
    expect(m.tryAct(chef, 'attribuer', { contract: 1, seat: a }).ok).toBe(false);
    m.act(chef, 'attribuer', { contract: 0, seat: a });
    expect(r(m).contracts[0]!.owner).toBe(a);
    expect(r(m).offer).toBeNull();
    for (let i = 1; i < 4; i++) {
      m.act(chef, 'proposer', { contract: i });
      m.act(a, 'repondre', { oui: true });
      m.act(b, 'repondre', { oui: true });
      m.act(chef, 'attribuer', { contract: i, seat: chef });
    }
    expect(m.state.phase).toBe('plis');

    const m2 = start(12, 2);
    const ch = r(m2).chef;
    const other = others(m2, ch)[0]!;
    m2.act(ch, 'proposer', { contract: 0 });
    expect(m2.active).toEqual([other]);
    m2.act(other, 'repondre', { oui: false });
    m2.act(ch, 'attribuer', { contract: 0, seat: 'fantome' });
    expect(r(m2).contracts[0]!.owner).toBe('fantome');
  });

  it('jouer une carte qui ne fournit pas est refusé avec « Tu dois fournir … »', () => {
    const m = start(1);
    draftAll(m);
    const { seats, chef } = r(m);
    const next = seats[(seats.indexOf(chef) + 1) % 3]!;
    r(m).hands[chef] = [C('indigo', 3)];
    r(m).hands[next] = [C('indigo', 5), C('sel', 2)];
    expect(m.tryAct(next, 'jouer', { card: C('sel', 2) }).ok).toBe(false); // pas son tour
    m.act(chef, 'jouer', { card: C('indigo', 3) });
    expect(err(m.tryAct(next, 'jouer', { card: C('sel', 2) }))).toBe('Tu dois fournir Indigo.');
    expect(err(m.tryAct(next, 'jouer', { card: C('the', 2) }))).toBe('Tu n’as pas cette carte.');
    m.act(next, 'jouer', { card: C('indigo', 5) });
  });

  it('lanterne : position fausse refusée ; étoile refusée ; une seule par étape ; refusée après la 1re carte du pli', () => {
    const m = start(1);
    draftAll(m);
    const chef = r(m).chef;
    const [p, q] = others(m, chef) as [string, string];
    r(m).hands[p] = [C('the', 3), C('the', 7), C('sel', 5), C('etoile', 2)];
    expect(err(m.tryAct(p, 'lanterne', { card: C('the', 3), pos: 'haut' }))).not.toBe('OK');
    expect(m.tryAct(p, 'lanterne', { card: C('the', 3), pos: 'milieu' }).ok).toBe(false);
    expect(m.tryAct(p, 'lanterne', { card: C('etoile', 2), pos: 'milieu' }).ok).toBe(false);
    expect(m.tryAct(p, 'lanterne', { card: C('sel', 5), pos: 'haut' }).ok).toBe(false);
    expect(m.tryAct(p, 'lanterne', { card: C('the', 7), pos: null }).ok).toBe(false);
    m.act(p, 'lanterne', { card: C('the', 7), pos: 'haut' });
    expect(m.tryAct(p, 'lanterne', { card: C('sel', 5), pos: 'milieu' }).ok).toBe(false);
    expect(view(m, q).lanterns[p]).toEqual({ card: C('the', 7), pos: 'haut', played: false });
    expect(view(m, q).lanterns[q]).toBe('disponible');
    expect(view(m, p).canLantern).toBe(false);
    expect(view(m, q).canLantern).toBe(true);
    expect(view(m, '0').log.at(-1)).toBe(`@{${p}} lève sa lanterne : Thé 7, sa plus forte.`);
    m.act(chef, 'jouer', { card: r(m).hands[chef]![0]! });
    expect(view(m, q).canLantern).toBe(false);
    const card = r(m).hands[q]!.find((c) => c.s !== 'etoile')!;
    for (const pos of ['haut', 'milieu', 'bas', null]) expect(m.tryAct(q, 'lanterne', { card, pos }).ok).toBe(false);

    const s = start(8); // silenceAvant 3
    draftAll(s);
    const h = r(s).hands['0']!.find((c) => c.s !== 'etoile')!;
    expect(err(s.tryAct('0', 'lanterne', { card: h, pos: null }))).toMatch(/3/);
    expect(view(s, '0').canLantern).toBe(false);
  });

  it('lanterne : played passe à true une fois sa carte jouée (état stocké inchangé)', () => {
    const m = start(1);
    draftAll(m);
    const { chef, seats } = r(m);
    seats.forEach((x, i) => { r(m).hands[x] = [C('the', i + 1), C('sel', i + 1)]; });
    const p = others(m, chef)[0]!;
    const lc = r(m).hands[p]![0]!;
    m.act(p, 'lanterne', { card: lc, pos: 'milieu' });
    expect(view(m, chef).lanterns[p]).toEqual({ card: lc, pos: 'milieu', played: false });
    for (let k = 0; k < seats.length; k++) {
      const x = seats[(seats.indexOf(chef) + k) % seats.length]!;
      m.act(x, 'jouer', { card: r(m).hands[x]![0]! });
    }
    expect(view(m, chef).lanterns[p]).toEqual({ card: lc, pos: 'milieu', played: true });
    expect(r(m).lanterns[p]).toEqual({ card: lc, pos: 'milieu' });
  });

  it('vent de sable : pos doit être null', () => {
    const m = start(15);
    draftAll(m);
    r(m).hands['1'] = [C('the', 3), C('sel', 5)];
    expect(m.tryAct('1', 'lanterne', { card: C('sel', 5), pos: 'milieu' }).ok).toBe(false);
    m.act('1', 'lanterne', { card: C('sel', 5), pos: null });
    expect(view(m, '2').lanterns['1']).toEqual({ card: C('sel', 5), pos: null, played: false });
  });

  it('feu : un refus annule ; accepté, échange dans le sens choisi, tentative +1 ; interdit étape 50 et après une lanterne', () => {
    const m = start(1);
    draftAll(m);
    const { seats, chef } = r(m);
    expect(view(m, '0').canDistress).toBe(true);
    m.act('0', 'feu', { dir: 'gauche' });
    expect(view(m, '1').canDistress).toBe(false);
    expect(m.tryAct(chef, 'jouer', { card: r(m).hands[chef]![0]! }).ok).toBe(false);
    m.act('1', 'refuser', {});
    expect(r(m).distress).toBeNull();
    m.act('2', 'feu', { dir: 'gauche' });
    m.act('0', 'accepter', {});
    expect(m.tryAct('0', 'ceder', { card: r(m).hands['0']!.find((c) => c.s !== 'etoile')! }).ok).toBe(false);
    m.act('1', 'accepter', {});
    expect(m.active.sort()).toEqual(['0', '1', '2']);
    const given: Record<string, Card> = {};
    for (const p of ['0', '1', '2']) {
      const star = r(m).hands[p]!.find((c) => c.s === 'etoile');
      if (star) expect(m.tryAct(p, 'ceder', { card: star }).ok).toBe(false);
      given[p] = r(m).hands[p]!.find((c) => c.s !== 'etoile')!;
      m.act(p, 'ceder', { card: given[p] });
      if (p !== '2') expect(view(m, '0').distress!.chosen).toContain(p);
    }
    for (const [i, p] of seats.entries()) {
      const to = seats[(i + 1) % 3]!;
      expect(r(m).hands[to]).toContainEqual(given[p]);
      expect(r(m).hands[p]).not.toContainEqual(given[p]);
    }
    expect(view(m, '0').distress!.done).toBe(true);
    expect(m.state.attempts['1']).toBe(2);
    expect(m.tryAct('0', 'feu', { dir: 'droite' }).ok).toBe(false);

    const d = start(1, 3, 'droite');
    draftAll(d);
    const s2 = r(d).seats;
    d.act('0', 'feu', { dir: 'droite' });
    d.act('1', 'accepter', {}); d.act('2', 'accepter', {});
    const g: Record<string, Card> = {};
    for (const p of ['0', '1', '2']) { g[p] = r(d).hands[p]!.find((c) => c.s !== 'etoile')!; d.act(p, 'ceder', { card: g[p] }); }
    for (const [i, p] of s2.entries()) expect(r(d).hands[s2[(i + 2) % 3]!]).toContainEqual(g[p]);

    const f = start(50);
    draftAll(f);
    expect(err(f.tryAct('0', 'feu', { dir: 'gauche' }))).toMatch(/interdit/);
    expect(view(f, '0').canDistress).toBe(false);
  });

  it('feu interdit après une lanterne', () => {
    const m = start(15); // vent de sable : pos null toujours valide
    draftAll(m);
    const shown = r(m).hands['1']!.find((c) => c.s !== 'etoile')!;
    m.act('1', 'lanterne', { card: shown, pos: null });
    expect(view(m, '0').log.at(-1)).toBe(`@{1} lève sa lanterne voilée : ${cardName(shown)}.`);
    expect(m.tryAct('0', 'feu', { dir: 'gauche' }).ok).toBe(false);
    expect(view(m, '0').canDistress).toBe(false);
  });

  it('la vue ne contient ni mains adverses, ni cartes cachées du fantôme, ni cartes cédées des autres', () => {
    const m = start(1, 2);
    draftAll(m);
    r(m).contracts[0]!.card = r(m).hands['0']![0]!; // contrat public pris dans la main de 0
    const v = JSON.stringify(view(m, '0'));
    for (const c of r(m).hands['1']!) expect(v).not.toContain(JSON.stringify(c));
    for (const p of r(m).piles) if (p.under) expect(v).not.toContain(JSON.stringify(p.under));
    const vw = view(m, '0');
    expect(vw.hand).toEqual(r(m).hands['0']);
    expect(vw.fantome).toEqual({ piles: r(m).piles.map((p) => ({ top: p.top, hidden: true })) });
    expect(JSON.stringify(vw)).not.toContain('under');
    // la carte du dessus jouée : la carte cachée apparaît, la pile n'a plus de dos ; une pile vide disparaît
    r(m).piles[0] = { top: C('sel', 1), under: null };
    r(m).piles[1] = { top: null, under: null };
    expect(view(m, '0').fantome!.piles.slice(0, 2)).toEqual([{ top: C('sel', 1), hidden: false }, { top: r(m).piles[2]!.top, hidden: true }]);
    expect(view(m, '0').fantome!.piles).toHaveLength(6);
    expect(vw.handCounts).toEqual({ '0': 13, '1': 13 });

    const t = start(1, 3);
    draftAll(t);
    r(t).contracts[0]!.card = r(t).hands['0']![0]!;
    t.act('0', 'feu', { dir: 'gauche' });
    t.act('1', 'accepter', {}); t.act('2', 'accepter', {});
    const ceded = r(t).hands['1']!.find((c) => c.s !== 'etoile')!;
    t.act('1', 'ceder', { card: ceded });
    const v2 = JSON.stringify(view(t, '0'));
    expect(v2).not.toContain(JSON.stringify(ceded));
    for (const c of r(t).hands['2']!) expect(v2).not.toContain(JSON.stringify(c));
    expect(view(t, '0').distress).toEqual({ dir: 'gauche', accepted: ['0', '1', '2'], chosen: ['1'], done: false });
  });

  it('réussite → étape suivante débloquée ; échec → raison dans outcome', () => {
    const setup = (owner: 'chef' | 'other') => {
      const m = start(1);
      draftAll(m);
      const { chef } = r(m);
      const [a, b] = others(m, chef) as [string, string];
      r(m).contracts[0]!.card = C('sel', 9);
      r(m).contracts[0]!.owner = owner === 'chef' ? chef : a;
      r(m).hands[chef] = [C('sel', 9), C('the', 4)];
      r(m).hands[a] = [C('the', 1), C('the', 5)];
      r(m).hands[b] = [C('the', 2), C('the', 6)];
      const seats = r(m).seats;
      m.act(chef, 'jouer', { card: C('sel', 9) });
      for (const k of [1, 2]) { const p = seats[(seats.indexOf(chef) + k) % 3]!; m.act(p, 'jouer', { card: r(m).hands[p]![0]! }); }
      return { m, chef, a };
    };
    const w = setup('chef');
    expect(w.m.state.phase).toBe('fin');
    expect(view(w.m, '0').outcome).toEqual({ status: 'win' });
    expect(view(w.m, '0').lastTrick!.winner).toBe(w.chef);
    expect(view(w.m, '0').log[0]).toBe(`Pli 1 · @{${w.chef}} remporte le pli et livre Sel 9.`);
    w.m.act('2', 'continuer', {});
    expect(w.m.state.phase).toBe('route');
    expect(view(w.m, '0').unlocked).toEqual([1, 2]);
    expect(w.m.state.won).toEqual([1]);

    const f = setup('other');
    expect(view(f.m, '0').outcome).toEqual({ status: 'fail', reason: `@{${f.chef}} a remporté Sel 9, promis à @{${f.a}}.`, contract: 0 });
    f.m.act('0', 'continuer', {});
    expect(f.m.state.won).toEqual([]);
    f.m.act('1', 'terminer', {});
    expect(f.m.result).toEqual({ winners: [], scores: { '0': 0, '1': 0, '2': 0 } });
  });

  it('legalActions = exactement les coups acceptés', () => {
    const def = rules as unknown as GameDefinition<State, unknown>;
    const seats = ['0', '1', '2', '3', 'fantome', 'x'];
    const cards = deck();
    const candidates: ActionIntent[] = [{ name: 'terminer', payload: {} }, { name: 'continuer', payload: {} },
      { name: 'accepter', payload: {} }, { name: 'refuser', payload: {} },
      { name: 'feu', payload: { dir: 'gauche' } }, { name: 'feu', payload: { dir: 'droite' } },
      { name: 'repondre', payload: { oui: true } }, { name: 'repondre', payload: { oui: false } }];
    for (let mission = 0; mission <= 51; mission++) candidates.push({ name: 'partir', payload: { mission } });
    for (const seat of seats) for (const role of ['souffrant', 'porteur']) candidates.push({ name: 'designer', payload: { role, seat } });
    for (let contract = -1; contract < 8; contract++) {
      candidates.push({ name: 'prendre', payload: { contract } }, { name: 'prendre', payload: { contract, pourFantome: true } },
        { name: 'proposer', payload: { contract } });
      for (const seat of seats) candidates.push({ name: 'attribuer', payload: { contract, seat } });
    }
    for (const card of cards) {
      candidates.push({ name: 'jouer', payload: { card } }, { name: 'jouer', payload: { card, pourFantome: true } }, { name: 'ceder', payload: { card } });
      for (const pos of ['haut', 'milieu', 'bas', null]) candidates.push({ name: 'lanterne', payload: { card, pos } });
    }
    const key = (a: ActionIntent): string => JSON.stringify([a.name, a.payload]);
    const phases = new Set<string>();
    const names = new Set<string>();
    for (const [players, target] of [[3, 12], [2, 24], [3, 6], [2, 15], [3, 1]] as const) {
      let match = deterministic(() => createMatch(def, { playerCount: players, seed: `legal-${target}` }));
      match.game.won = Array.from({ length: target - 1 }, (_, i) => i + 1);
      const rnd = (n: number): number => (match.seq * 7919 + n * 104729) % 9973;
      for (let step = 0; step < 24 && !match.result; step++) {
        phases.add(match.game.phase);
        const picks: Array<[string, ActionIntent]> = [];
        for (const p of match.players) {
          const legal = def.legalActions!(match.game, p);
          const legalKeys = new Set(legal.map(key));
          for (const a of candidates) {
            const ok = deterministic(() => applyAction(def, match, p, a)).ok;
            expect(ok, `${p} ${key(a)}`).toBe(legalKeys.has(key(a)));
          }
          const playable = legal.filter((x) => x.name !== 'terminer' && x.name !== 'refuser'
            && (x.name !== 'partir' || (x.payload as { mission: number }).mission === target));
          if (playable.length) picks.push([p, playable[rnd(playable.length) % playable.length]!]);
        }
        const [p, a] = picks[rnd(picks.length) % picks.length]!;
        names.add(a.name);
        const res = deterministic(() => applyAction(def, match, p, a));
        if (!res.ok) throw new Error('legal refused');
        match = res.match;
      }
    }
    for (const ph of ['route', 'designation', 'repartition', 'plis']) expect(phases.has(ph), ph).toBe(true);
    for (const n of ['partir', 'designer', 'prendre', 'proposer', 'repondre', 'attribuer', 'jouer']) expect(names.has(n), n).toBe(true);
  }, 120_000);
});

describe('marche aléatoire', () => {
  it('chaque étape (1–50) × 2–5 joueurs × 2 graines va jusqu’à la fin puis revient à la route', () => {
    const def = rules as unknown as GameDefinition<State, unknown>;
    const seen = new Set<string>();
    for (let mission = 1; mission <= 50; mission++) for (const players of [2, 3, 4, 5]) for (const g of [0, 1]) {
      const where = `étape ${mission}, ${players} j, graine ${g}`;
      let match = deterministic(() => createMatch(def, { playerCount: players, seed: `walk-${mission}-${players}-${g}` }));
      match.game.won = Array.from({ length: 49 }, (_, i) => i + 1);
      let x = mission * 7919 + players * 104729 + g;
      const rnd = (n: number): number => { x = (x * 1103515245 + 12345) % 2147483648; return x % n; };
      const step = (p: string, a: ActionIntent): void => {
        const res = deterministic(() => applyAction(def, match, p, a));
        if (!res.ok) throw new Error(`${where} : ${JSON.stringify(a)} refusé (${res.error.message})`);
        match = res.match;
      };
      step('0', { name: 'partir', payload: { mission } });
      for (let n = 0; match.game.phase !== 'fin'; n++) {
        expect(n, where).toBeLessThan(2000);
        expect(match.active.length, `${where} : aucun actif en ${match.game.phase}`).toBeGreaterThan(0);
        seen.add(match.game.phase);
        let opts = match.active.flatMap((p) => def.legalActions!(match.game, p).map((a) => [p, a] as const));
        expect(opts.length, `${where} : actif sans coup légal`).toBeGreaterThan(0);
        const keep = opts.filter(([, a]) => a.name !== 'refuser');
        if (keep.length) opts = keep;
        const [p, a] = opts[rnd(opts.length)]!;
        step(p, a);
      }
      expect(match.game.round!.outcome!.status, where).not.toBe('continue');
      step(match.active[0]!, { name: 'continuer', payload: {} });
      expect(match.game.phase, where).toBe('route');
    }
    for (const ph of ['designation', 'repartition', 'plis']) expect(seen.has(ph), ph).toBe(true);
  }, 120_000);
});
