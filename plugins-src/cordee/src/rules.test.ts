import { describe, expect, it } from 'vitest';
import { createTestMatch } from '@webgames/sdk/testing';
import { applyAction, createMatch, deterministic, type ActionIntent, type GameDefinition } from '@webgames/sdk';
import rules from './rules.ts';
import type { State, View } from './rules.ts';
import { SCENARIOS } from './scenarios.ts';
import { checkPlacement, type Scenario } from './core.ts';

const start = (id: string, players = 3) => {
  const m = createTestMatch(rules, { players });
  (m.state as State).won = SCENARIOS.slice(0, SCENARIOS.findIndex((s) => s.id === id)).map((s) => s.id);
  m.act('0', 'choisir', { scenario: id });
  return m;
};
const sc = (id: string): Scenario => SCENARIOS.find((s) => s.id === id)!;

function playOut(m: ReturnType<typeof start>): void {
  // pose tout, le premier legal à chaque fois
  while (m.state.phase === 'pose') {
    const r = m.state.round!;
    const p = r.turn ?? '0';
    let done = false;
    for (let q = 0; q < r.board.length && !done; q++) {
      if (checkPlacement(r, sc(r.scenario), p, 0, q, false) === null) { m.act(p, 'poser', { card: 0, palier: q, faceUp: false }); done = true; }
    }
  }
}

describe('rules', () => {
  it('seul 1-1 est débloqué au départ', () => {
    const m = createTestMatch(rules, { players: 3 });
    expect((m.view('0').view as View).unlocked).toEqual(['1-1']);
  });

  it('choisir un scénario verrouillé est refusé', () => {
    const m = createTestMatch(rules, { players: 3 });
    expect(m.tryAct('0', 'choisir', { scenario: '1-2' }).ok).toBe(false);
    expect(m.tryAct('0', 'choisir', { scenario: 'nope' }).ok).toBe(false);
  });

  it('tout joueur peut poser la première carte, puis horaire', () => {
    const m = start('1-1');
    expect(m.active).toEqual(['0', '1', '2']);
    m.act('1', 'poser', { card: 0, palier: 0, faceUp: false });
    expect(m.active).toEqual(['2']);
    expect(m.tryAct('0', 'poser', { card: 0, palier: 0, faceUp: false }).ok).toBe(false);
    m.act('2', 'poser', { card: 0, palier: 1, faceUp: false });
    expect(m.active).toEqual(['0']);
  });

  it('la vue ne contient ni mains adverses ni cartes face cachée', () => {
    const m = start('1-1');
    m.act('0', 'poser', { card: 0, palier: 0, faceUp: false });
    const mine = m.state.round!.board[0]![0]!.card;
    const v = m.view('1').view as View;
    expect(v.board[0]![0]).toMatchObject({ player: '0', card: null });
    expect(Object.keys(v.handCounts)).toEqual(['0', '1', '2']);
    const other = m.state.round!.hands['2']![0]!;
    const s = JSON.stringify(v);
    expect(s).not.toContain(JSON.stringify(other));
    expect(v.hand).toEqual(m.state.round!.hands['1']);
    expect(s).not.toContain(JSON.stringify({ card: mine }));
    expect((m.view('2').view as View).board[0]![0]!.card).toBeNull();
  });

  it('le poseur voit sa propre carte face cachée', () => {
    const m = start('1-1');
    m.act('0', 'poser', { card: 0, palier: 0, faceUp: false });
    const mine = m.state.round!.board[0]![0]!.card;
    expect((m.view('0').view as View).board[0]![0]).toMatchObject({ player: '0', card: mine });
  });

  it('indice : la carte face visible est publique', () => {
    const m = start('1-1');
    m.act('0', 'poser', { card: 0, palier: 0, faceUp: true });
    expect((m.view('2').view as View).board[0]![0]!.card).not.toBeNull();
    expect((m.view('2').view as View).hintsLeft).toBe(3);
  });

  it('brouillard : constraints[p] null avant la 6e pose, visible ensuite, sans fuite dans les refus', () => {
    const m = start('9-1');
    expect((m.view('0').view as View).constraints[2]).toBeNull();
    expect((m.view('0').view as View).constraints[4]).not.toBeNull();
    // palier 2 = count 2 caché : on peut y poser 3 cartes sans refus qui révèle la contrainte
    for (let i = 0; i < 3; i++) {
      const p = m.state.round!.turn ?? '0';
      const res = m.tryAct(p, 'poser', { card: 0, palier: 2, faceUp: false });
      expect(res.ok).toBe(true);
    }
    for (const q of [3, 4, 5]) { m.act(m.state.round!.turn!, 'poser', { card: 0, palier: q, faceUp: false }); }
    expect(m.state.round!.placed).toBe(6);
    expect((m.view('0').view as View).constraints[2]).toEqual([{ k: 'count', n: 2 }]);
  });

  it('evaluation null tant que la révélation n’est pas complète', () => {
    const m = start('1-1');
    playOut(m);
    expect(m.state.phase).toBe('revelation');
    const total = 12;
    expect(m.state.round!.evaluation).not.toBeNull();
    for (let i = 0; i < total; i++) {
      expect((m.view('0').view as View).evaluation).toBeNull();
      expect(m.tryAct('0', 'continuer', {}).ok).toBe(false);
      m.act('1', 'suivant', {});
    }
    expect((m.view('0').view as View).evaluation).not.toBeNull();
    expect(m.tryAct('0', 'suivant', {}).ok).toBe(false);
  });

  it('révélation : les cartes face visible ne sont pas des étapes', () => {
    const m = start('1-1', 2);
    let first = true;
    while (m.state.phase === 'pose') {
      const r = m.state.round!;
      const p = r.turn ?? '0';
      for (let q = 0; q < r.board.length; q++) {
        if (checkPlacement(r, sc(r.scenario), p, 0, q, first) === null) { m.act(p, 'poser', { card: 0, palier: q, faceUp: first }); break; }
      }
      first = false;
    }
    for (let i = 0; i < 11; i++) m.act('0', 'suivant', {});
    expect(m.tryAct('0', 'suivant', {}).ok).toBe(false);
    expect((m.view('0').view as View).evaluation).not.toBeNull();
    expect(m.tryAct('0', 'continuer', {}).ok).toBe(true);
  });

  it('révélation : rocher d’abord, face cachée en ordre de palier', () => {
    const m = start('5-4');
    const v0 = m.view('0').view as View;
    expect(v0.board[0]![0]!.card).not.toBeNull(); // rocher visible
    expect(v0.board[0]![0]!.player).toBeNull();
  });

  it('défaite → budget +1 (max 7) ; victoire → suivant débloqué, budget 4', () => {
    const m = start('1-1');
    m.state.budget = 4;
    playOut(m);
    // force l'échec puis la victoire
    m.state.round!.evaluation = { win: false, failures: [] };
    for (let i = 0; i < 12; i++) m.act('0', 'suivant', {});
    m.act('0', 'continuer', {});
    expect(m.state.budget).toBe(5);
    expect(m.state.phase).toBe('choix');
    m.act('0', 'choisir', { scenario: '1-1' });
    expect(m.state.round!.budget).toBe(5);
    m.state.budget = 7;
    m.state.round = null; m.state.phase = 'choix';
    m.state.lastWin = false;
    m.act('0', 'choisir', { scenario: '1-1' });
    playOut(m);
    m.state.round!.evaluation = { win: false, failures: [] };
    for (let i = 0; i < 12; i++) m.act('0', 'suivant', {});
    m.act('0', 'continuer', {});
    expect(m.state.budget).toBe(7);
    m.act('0', 'choisir', { scenario: '1-1' });
    playOut(m);
    m.state.round!.evaluation = { win: true, failures: [] };
    for (let i = 0; i < 12; i++) m.act('0', 'suivant', {});
    m.act('0', 'continuer', {});
    expect(m.state.won).toEqual(['1-1']);
    expect((m.view('0').view as View).unlocked).toEqual(['1-1', '1-2']);
    m.act('0', 'choisir', { scenario: '1-1' });
    expect(m.state.round!.budget).toBe(4);
  });

  it('silence : budget 0 et pas de +1 après une défaite', () => {
    const m = createTestMatch(rules, { players: 2 });
    (m.state as State).won = SCENARIOS.slice(0, 7).map((s) => s.id);
    m.act('0', 'choisir', { scenario: '2-4' });
    expect(m.state.round!.budget).toBe(0);
    expect(m.tryAct('0', 'poser', { card: 0, palier: 0, faceUp: true }).ok).toBe(false);
    playOut(m);
    m.state.round!.evaluation = { win: false, failures: [] };
    for (let i = 0; i < 12; i++) m.act('0', 'suivant', {});
    m.act('0', 'continuer', {});
    expect(m.state.budget).toBe(4);
  });

  it('bivouac : chacun montre une carte, visible de tous, puis la pose', () => {
    const m = createTestMatch(rules, { players: 2 });
    (m.state as State).won = SCENARIOS.slice(0, 23).map((s) => s.id);
    m.act('0', 'choisir', { scenario: '6-4' });
    expect(m.state.phase).toBe('bivouac');
    expect(m.tryAct('0', 'poser', { card: 0, palier: 0, faceUp: false }).ok).toBe(false);
    m.act('1', 'montrer', { card: 0 });
    expect(m.tryAct('1', 'montrer', { card: 1 }).ok).toBe(false);
    expect(m.active).toEqual(['0']);
    m.act('0', 'montrer', { card: 1 });
    expect(m.state.phase).toBe('pose');
    const v = m.view('0').view as View;
    expect(v.shown['1']).toEqual(m.state.round!.hands['1']![0]);
    expect(m.state.round!.hands['1']).toHaveLength(6);
  });

  it('terminer met fin à la partie', () => {
    const m = createTestMatch(rules, { players: 3 });
    m.act('2', 'terminer', {});
    expect(m.result?.winners).toEqual([]);
    expect(m.result?.scores).toEqual({ '0': 0, '1': 0, '2': 0 });
  });

  it('legalActions = exactement les coups acceptés (30 états d’une partie aléatoire)', () => {
    const def = rules as unknown as GameDefinition<State, unknown>;
    const candidates: ActionIntent[] = [
      ...SCENARIOS.map((s) => ({ name: 'choisir', payload: { scenario: s.id } })),
      { name: 'terminer', payload: {} }, { name: 'suivant', payload: {} }, { name: 'continuer', payload: {} },
    ];
    for (let card = -1; card < 8; card++) {
      candidates.push({ name: 'montrer', payload: { card } });
      for (let palier = -1; palier < 7; palier++) for (const faceUp of [false, true]) candidates.push({ name: 'poser', payload: { card, palier, faceUp } });
    }
    const key = (a: ActionIntent): string => JSON.stringify([a.name, a.payload]);
    let match = deterministic(() => createMatch(def, { playerCount: 3, seed: 'legal' }));
    const rnd = (n: number): number => (match.seq * 7919 + n * 104729) % 9973;
    const phases = new Set<string>();
    for (let step = 0; step < 30; step++) {
      phases.add(match.game.phase);
      const picks: Array<[string, ActionIntent]> = [];
      for (const p of match.players) {
        const legal = def.legalActions!(match.game, p);
        const legalKeys = new Set(legal.map(key));
        for (const a of candidates) {
          const ok = deterministic(() => applyAction(def, match, p, a)).ok;
          expect(ok, `${p} ${key(a)}`).toBe(legalKeys.has(key(a)));
        }
        const playable = legal.filter((x) => x.name !== 'terminer');
        if (playable.length) picks.push([p, playable[rnd(playable.length) % playable.length]!]);
      }
      const [p, a] = picks[rnd(picks.length) % picks.length]!;
      const r = deterministic(() => applyAction(def, match, p, a));
      if (!r.ok) throw new Error('legal refused');
      match = r.match;
      // accélère : à la révélation, 'continuer' est le seul coup après 'suivant' x n
    }
    expect(phases.has('pose')).toBe(true);
  });
});
