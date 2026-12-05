import { describe, expect, it } from 'vitest';
import { createRandom, seedToRngState } from '@webgames/sdk';
import { CARDS, FACES, count, deck, drawOne, neighbour, roll } from './core.ts';
import type { Kind } from './core.ts';

const rnd = (seed: string) => createRandom(seedToRngState(seed)).random;

describe('zenith core', () => {
  it('deck : 36 cartes, 3 de chaque sorte', () => {
    const d = deck();
    expect(d).toHaveLength(36);
    for (const k of Object.keys(CARDS)) expect(d.filter((x) => x === k)).toHaveLength(3);
  });

  it('roll : n faces parmi FACES, déterministe à graine égale', () => {
    const a = roll(50, rnd('s'));
    expect(a).toHaveLength(50);
    expect(a.every((f) => FACES.includes(f))).toBe(true);
    expect(roll(50, rnd('s'))).toEqual(a);
    expect(count(['soleil', 'nuage', 'soleil'], 'soleil')).toBe(2);
  });

  it('drawOne remélange la défausse quand la pioche est vide et retourne null quand tout est vide', () => {
    const p = { draw: ['calme'] as Kind[], discard: ['vent', 'troc'] as Kind[] };
    expect(drawOne(p, rnd('a'))).toBe('calme');
    const c = drawOne(p, rnd('a'));
    expect(['vent', 'troc']).toContain(c);
    expect(p.discard).toEqual([]);
    expect(p.draw).toHaveLength(1);
    drawOne(p, rnd('a'));
    expect(drawOne(p, rnd('a'))).toBeNull();
  });

  it('neighbour : gauche = suivant, droite = précédent, en boucle', () => {
    const s = ['a', 'b', 'c'];
    expect(neighbour(s, 'a', 'gauche')).toBe('b');
    expect(neighbour(s, 'c', 'gauche')).toBe('a');
    expect(neighbour(s, 'a', 'droite')).toBe('c');
    expect(neighbour(s, 'b', 'droite')).toBe('a');
  });

  it('CARDS : coûts 0,0,1,1,1,1,2,2,2,2,3,3', () => {
    expect(Object.values(CARDS).map((c) => c.cost)).toEqual([0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3]);
    expect(CARDS.grandLargage.name).toBe('Grand largage');
  });
});
