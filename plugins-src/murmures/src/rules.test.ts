import { describe, expect, it } from 'vitest';
import { createTestMatch } from '@webgames/sdk/testing';
import { normalize, WORDS } from './words.js';
import game, { type Kind, type State } from './rules.js';

const newMatch = (players = 4, seed = 'm') => createTestMatch(game, { players, seed });
type M = ReturnType<typeof newMatch>;

/** Known key: 0-8 team a, 9-16 team b, 17-23 neutre, 24 piege (tests only). */
const KEY: Kind[] = [
  ...Array<Kind>(9).fill('a'),
  ...Array<Kind>(8).fill('b'),
  ...Array<Kind>(7).fill('neutre'),
  'piege',
];
function force(m: M, opts: { key?: Kind[]; revealed?: number[] } = {}): State {
  const s = m.state;
  s.key = [...(opts.key ?? KEY)];
  for (const i of opts.revealed ?? []) s.revealed[i] = true;
  return s;
}
const roles = (s: State) => ({
  capA: s.captains.a,
  capB: s.captains.b,
  guessA: s.teams.a.filter((p) => p !== s.captains.a),
  guessB: s.teams.b.filter((p) => p !== s.captains.b),
});
const msg = (r: ReturnType<M['tryAct']>) => (!r.ok ? r.error.message : 'ok');

describe('words', () => {
  it('at least 400 words, single lowercase words, no duplicates after normalize, no "indice"', () => {
    expect(WORDS.length).toBeGreaterThanOrEqual(400);
    expect(new Set(WORDS.map(normalize)).size).toBe(WORDS.length);
    expect(WORDS.map(normalize)).not.toContain('indice');
    for (const w of WORDS) expect(w).toMatch(/^\p{Ll}+$/u);
  });

  it('normalize strips accents, case and surrounding spaces', () => {
    expect(normalize('  ÉCOLE ')).toBe('ecole');
    expect(normalize('Forêt')).toBe('foret');
    expect(normalize('Cœur')).toBe('coeur');
    expect(normalize('Æther')).toBe('aether');
  });
});

describe('murmures rules', () => {
  it('setup at 4 players: 2 teams of 2, key 9/8/7/1, team a starts with its captain', () => {
    for (const seed of ['a', 'b', 'c']) {
      const s = newMatch(4, seed).state;
      expect(s.teams.a).toHaveLength(2);
      expect(s.teams.b).toHaveLength(2);
      expect([...s.teams.a, ...s.teams.b].sort()).toEqual(['0', '1', '2', '3']);
      expect(s.captains).toEqual({ a: s.teams.a[0], b: s.teams.b[0] });
      expect(s.words).toHaveLength(25);
      expect(new Set(s.words).size).toBe(25);
      for (const w of s.words) expect(WORDS).toContain(w);
      const count = (k: Kind) => s.key.filter((x) => x === k).length;
      expect([count('a'), count('b'), count('neutre'), count('piege')]).toEqual([9, 8, 7, 1]);
      expect(s.revealed).toEqual(Array(25).fill(false));
      expect(s).toMatchObject({ turn: 'a', phase: 'indice', clue: null, winner: null });
      expect(newMatch(4, seed).active).toEqual([s.captains.a]);
    }
  });

  it('filtered view: guessers see no key and only revealed cells; captains see the key', () => {
    const m = newMatch();
    const s = force(m);
    const { capA, capB, guessA, guessB } = roles(s);
    m.act(capA, 'clue', { word: 'chose', count: 2 });
    m.act(guessA[0]!, 'guess', { index: 17 });
    const v = m.view(guessA[0]!).view;
    expect(v.key).toBeNull();
    expect(v.revealed[17]).toBe('neutre');
    expect(v.revealed.filter((x) => x !== null)).toHaveLength(1);
    expect(v.myTeam).toBe('a');
    expect(v.remaining).toEqual({ a: 9, b: 8 });
    expect(m.view(guessB[0]!).view.myTeam).toBe('b');
    expect(m.view(capA).view.key).toHaveLength(25);
    expect(m.view(capB).view.key).toEqual(KEY);
    expect(v.log).toEqual(m.state.log);
  });

  it('refused clues', () => {
    const m = newMatch();
    const s = force(m);
    const { capA, guessA } = roles(s);
    const grid = s.words[3]!;
    const shout = grid.toUpperCase().replace(/E/g, 'É');
    expect(msg(m.tryAct(capA, 'clue', { word: shout, count: 1 }))).toBe('Ce mot est sur la grille');
    expect(msg(m.tryAct(capA, 'clue', { word: ` ${grid} `, count: 1 }))).toBe('Ce mot est sur la grille');
    expect(msg(m.tryAct(capA, 'clue', { word: 'deux mots', count: 1 }))).toBe('Un seul mot, sans espace');
    expect(msg(m.tryAct(capA, 'clue', { word: '', count: 1 }))).toBe('Un seul mot, sans espace');
    expect(msg(m.tryAct(capA, 'clue', { word: '-', count: 1 }))).toBe('Un seul mot, sans espace');
    expect(msg(m.tryAct(capA, 'clue', { word: 'a'.repeat(31), count: 1 }))).toBe('Un seul mot, sans espace');
    expect(msg(m.tryAct(capA, 'clue', { word: 'chose', count: 0 }))).toBe('Le chiffre va de 1 à 9');
    expect(msg(m.tryAct(capA, 'clue', { word: 'chose', count: 10 }))).toBe('Le chiffre va de 1 à 9');
    // a guesser is not active during the clue phase
    const off = m.tryAct(guessA[0]!, 'clue', { word: 'chose', count: 1 });
    expect(!off.ok && off.error.code).toBe('NOT_ACTIVE');
    m.act(capA, 'clue', { word: ' Arc-en-ciel ', count: 2 });
    expect(m.state.clue).toEqual({ word: 'Arc-en-ciel', count: 2 });
    expect(m.state.log.at(-1)).toBe("Indice de l'équipe Ambre : Arc-en-ciel 2");
    // active guesser trying to give a clue
    expect(msg(m.tryAct(guessA[0]!, 'clue', { word: 'chose', count: 1 }))).toBe('Seul ton capitaine donne l\'indice');
  });

  it('ligatures: « coeur » is refused when « cœur » is on the grid', () => {
    const m = newMatch();
    const s = force(m);
    s.words[3] = 'cœur';
    expect(msg(m.tryAct(roles(s).capA, 'clue', { word: 'coeur', count: 1 }))).toBe('Ce mot est sur la grille');
  });

  it('a revealed grid word may be used as a clue', () => {
    const m = newMatch();
    const s = force(m, { revealed: [3] });
    expect(m.tryAct(roles(s).capA, 'clue', { word: s.words[3]!, count: 1 }).ok).toBe(true);
  });

  it('right guess decrements guessesLeft; a neutral guess passes the turn', () => {
    const m = newMatch();
    const s = force(m);
    const { capA, capB, guessA } = roles(s);
    m.act(capA, 'clue', { word: 'chose', count: 2 });
    expect(m.state.guessesLeft).toBe(3);
    expect(m.active).toEqual(guessA);
    m.act(guessA[0]!, 'guess', { index: 0 });
    expect(m.state.guessesLeft).toBe(2);
    expect(m.state.revealed[0]).toBe(true);
    expect(m.state.log.at(-1)).toBe(`${s.words[0]} : Ambre`);
    expect(msg(m.tryAct(guessA[0]!, 'guess', { index: 0 }))).toBe('Cette case est déjà révélée');
    m.act(guessA[0]!, 'guess', { index: 17 });
    expect(m.state.log.slice(-2)).toEqual([`${s.words[17]} : neutre`, 'Fin du tour']);
    expect(m.state).toMatchObject({ turn: 'b', phase: 'indice', clue: null });
    expect(m.active).toEqual([capB]);
  });

  it('guessesLeft reaching 0 passes the turn', () => {
    const m = newMatch();
    const { capA, capB, guessA } = roles(force(m));
    m.act(capA, 'clue', { word: 'chose', count: 1 });
    m.act(guessA[0]!, 'guess', { index: 0 });
    m.act(guessA[0]!, 'guess', { index: 1 });
    expect(m.state).toMatchObject({ turn: 'b', phase: 'indice' });
    expect(m.active).toEqual([capB]);
  });

  it('guessing an opponent cell passes the turn; if it was their last, they win', () => {
    const m = newMatch();
    const s = force(m, { revealed: [9, 10, 11, 12, 13, 14, 15] });
    const { capA, guessA } = roles(s);
    m.act(capA, 'clue', { word: 'chose', count: 1 });
    m.act(guessA[0]!, 'guess', { index: 16 });
    expect(m.state.log.at(-1)).toBe(`${s.words[16]} : Azur`);
    expect(m.result).toEqual({ winners: s.teams.b });
  });

  it('guessing the trap: the other team wins; everyone then sees the key and has no legal action', () => {
    const m = newMatch();
    const s = force(m);
    const { capA, guessA, guessB } = roles(s);
    m.act(capA, 'clue', { word: 'chose', count: 1 });
    m.act(guessA[0]!, 'guess', { index: 24 });
    expect(m.state.log.at(-1)).toBe(`${s.words[24]} : piège`);
    expect(m.state.winner).toBe('b');
    expect(m.result).toEqual({ winners: s.teams.b });
    expect(m.view(guessA[0]!).view.key).toEqual(KEY);
    expect(m.view(guessB[0]!).view.key).toEqual(KEY);
    for (const p of ['0', '1', '2', '3']) expect(game.legalActions!(m.state, p)).toEqual([]);
  });

  it('stop: refused before any guess, passes the turn after one', () => {
    const m = newMatch();
    const { capA, capB, guessA } = roles(force(m));
    m.act(capA, 'clue', { word: 'chose', count: 3 });
    expect(msg(m.tryAct(guessA[0]!, 'stop', {}))).toBe("Fais au moins une proposition avant de t'arrêter");
    m.act(guessA[0]!, 'guess', { index: 0 });
    m.act(guessA[0]!, 'stop', {});
    expect(m.state.log.at(-1)).toBe('Fin du tour');
    expect(m.state).toMatchObject({ turn: 'b', phase: 'indice' });
    expect(m.active).toEqual([capB]);
  });

  it('finding all own cells wins', () => {
    const m = newMatch();
    const s = force(m, { revealed: [0, 1, 2, 3, 4, 5, 6, 7] });
    const { capA, guessA } = roles(s);
    m.act(capA, 'clue', { word: 'chose', count: 1 });
    m.act(guessA[0]!, 'guess', { index: 8 });
    expect(m.result).toEqual({ winners: s.teams.a });
  });

  it('at 5 players, both guessers of the playing team are active and either may act', () => {
    const m = newMatch(5);
    const s = force(m);
    const { capA, guessA } = roles(s);
    expect(s.teams.a).toHaveLength(3);
    m.act(capA, 'clue', { word: 'chose', count: 2 });
    expect(m.active).toEqual(guessA);
    m.act(guessA[0]!, 'guess', { index: 0 });
    m.act(guessA[1]!, 'guess', { index: 1 });
    expect(m.state.revealed.filter(Boolean)).toHaveLength(2);
  });

  it('log keeps the last 50 entries', () => {
    const m = newMatch();
    const s = force(m);
    s.log = Array.from({ length: 50 }, (_, i) => `x${i}`);
    m.act(roles(s).capA, 'clue', { word: 'chose', count: 1 });
    expect(m.state.log).toHaveLength(50);
    expect(m.state.log[0]).toBe('x1');
  });

  it('legalActions: every listed action is accepted; players who cannot act get []', () => {
    const m = newMatch();
    const s = force(m, { revealed: [5, 20] });
    const { capA, capB, guessA, guessB } = roles(s);
    const clues = game.legalActions!(m.state, capA);
    expect(clues).toEqual([1, 2, 3].map((count) => ({ name: 'clue', payload: { word: 'indice', count } })));
    for (const p of [capB, ...guessA, ...guessB]) expect(game.legalActions!(m.state, p)).toEqual([]);
    const base = () => {
      const n = newMatch();
      force(n, { revealed: [5, 20] });
      return n;
    };
    for (const a of clues) expect(base().tryAct(capA, a.name, a.payload).ok).toBe(true);

    m.act(capA, 'clue', { word: 'chose', count: 2 });
    const guesses = game.legalActions!(m.state, guessA[0]!);
    expect(guesses).toHaveLength(23);
    expect(guesses.map((a) => (a.payload as { index: number }).index)).not.toContain(5);
    for (const p of [capA, capB, ...guessB]) expect(game.legalActions!(m.state, p)).toEqual([]);
    const devine = () => {
      const n = base();
      n.act(capA, 'clue', { word: 'chose', count: 2 });
      return n;
    };
    for (const a of guesses) expect(devine().tryAct(guessA[0]!, a.name, a.payload).ok).toBe(true);

    m.act(guessA[0]!, 'guess', { index: 0 });
    const after = game.legalActions!(m.state, guessA[0]!);
    expect(after).toHaveLength(23);
    expect(after).toContainEqual({ name: 'stop', payload: {} });
    for (const a of after) {
      const n = devine();
      n.act(guessA[0]!, 'guess', { index: 0 });
      expect(n.tryAct(guessA[0]!, a.name, a.payload).ok).toBe(true);
    }
  });
});
