import { describe, expect, it } from 'vitest';
import { assignTeams, createRandom, deal, drawCards, seedToRngState, z, ENGINE_API_VERSION } from '../src/index.js';

const rnd = () => createRandom(seedToRngState('t')).random;

describe('toolkit', () => {
  it('re-exports engine and zod', () => {
    expect(ENGINE_API_VERSION).toBeDefined();
    expect(z.string().parse('x')).toBe('x');
  });

  it('deal: 3 players x 7 of 108, nothing lost or duplicated', () => {
    const cards = Array.from({ length: 108 }, (_, i) => i);
    const { hands, rest } = deal(cards, ['a', 'b', 'c'], 7);
    expect(Object.values(hands).map((h) => h.length)).toEqual([7, 7, 7]);
    expect(rest).toHaveLength(87);
    const all = [...Object.values(hands).flat(), ...rest];
    expect(new Set(all).size).toBe(108);
    expect(hands['a']).toEqual([0, 3, 6, 9, 12, 15, 18]);
    expect(cards).toHaveLength(108);
  });

  it('deal: throws on too many or invalid count', () => {
    expect(() => deal([1, 2], ['a', 'b'], 2)).toThrow(RangeError);
    expect(() => deal([1, 2], ['a'], -1)).toThrow(RangeError);
    expect(() => deal([1, 2], ['a'], 1.5)).toThrow(RangeError);
  });

  it('drawCards: draws from the end', () => {
    const pile = { draw: [1, 2, 3], discard: [] as number[] };
    expect(drawCards(pile, 2, rnd())).toEqual([3, 2]);
    expect(pile.draw).toEqual([1]);
  });

  it('drawCards: reshuffles discard except last', () => {
    const pile = { draw: [] as string[], discard: ['a', 'b', 'c'] };
    const got = drawCards(pile, 1, rnd());
    expect(['a', 'b']).toContain(got[0]);
    expect(pile.discard).toEqual(['c']);
    expect(pile.draw).toHaveLength(1);
  });

  it('drawCards: all empty -> []', () => {
    expect(drawCards({ draw: [], discard: [] }, 3, rnd())).toEqual([]);
    expect(drawCards({ draw: [], discard: ['x'] }, 3, rnd())).toEqual([]);
  });

  it('assignTeams: 5 players / 2 teams', () => {
    const players = ['a', 'b', 'c', 'd', 'e'];
    const teams = assignTeams(players, 2, rnd());
    expect(teams.map((t) => t.length).sort()).toEqual([2, 3]);
    expect(teams.flat().sort()).toEqual(players);
    expect(() => assignTeams(players, 0, rnd())).toThrow(RangeError);
    expect(() => assignTeams(players, 1.5, rnd())).toThrow(RangeError);
  });
});
