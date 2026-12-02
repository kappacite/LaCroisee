import { describe, expect, test } from 'vitest';
import { createRandom, seedToRngState } from '../src/index.js';

// Independent copy of the published bryc cyrb128 + sfc32 (plain JS style), used as known-answer oracle.
function refCyrb128(str: string): number[] {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0, k; i < str.length; i++) {
    k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}
function refSfc32(a: number, b: number, c: number, d: number): () => number {
  return () => {
    a |= 0; b |= 0; c |= 0; d |= 0;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
}

const make = (seed: string) => createRandom(seedToRngState(seed));

describe('random', () => {
  test('same seed → same sequence', () => {
    const a = make('abc').random;
    const b = make('abc').random;
    for (let i = 0; i < 100; i++) expect(a.float()).toBe(b.float());
  });

  test('known answer vs reference cyrb128 + sfc32', () => {
    for (const seed of ['abc', '', 'héllo wörld', 'seed-42']) {
      const st = seedToRngState(seed);
      expect(st).toEqual(refCyrb128(seed));
      const ref = refSfc32(...st);
      const { random } = createRandom(st);
      for (let i = 0; i < 50; i++) expect(random.float()).toBe(ref());
    }
  });

  test('float in [0,1)', () => {
    const { random } = make('f');
    for (let i = 0; i < 1000; i++) {
      const x = random.float();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });

  test('mutating state() result does not affect draws', () => {
    const a = make('m');
    const b = make('m');
    a.state().fill(0);
    for (let i = 0; i < 10; i++) expect(a.random.float()).toBe(b.random.float());
  });

  test('pick returns an element; shuffle deterministic', () => {
    const items = ['a', 'b', 'c', 'd'];
    const { random } = make('p');
    for (let i = 0; i < 50; i++) expect(items).toContain(random.pick(items));
    const xs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(make('z').random.shuffle(xs)).toEqual(make('z').random.shuffle(xs));
  });

  test('different seeds differ', () => {
    expect(make('abc').random.float()).not.toBe(make('abd').random.float());
  });

  test('state round-trip', () => {
    const a = make('abc');
    for (let i = 0; i < 10; i++) a.random.float();
    const b = createRandom(a.state());
    for (let i = 0; i < 10; i++) expect(b.random.float()).toBe(a.random.float());
  });

  test('int bounds', () => {
    const { random } = make('dice');
    const seen = new Set<number>();
    for (let i = 0; i < 10000; i++) {
      const n = random.int(6);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(5);
      seen.add(n);
    }
    expect(seen.size).toBe(6);
  });

  test('shuffle is pure', () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const out = make('s').random.shuffle(input);
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...out].sort((x, y) => x - y)).toEqual(input);
  });

  test('invalid arguments throw RangeError', () => {
    const { random } = make('x');
    expect(() => random.int(0)).toThrow(RangeError);
    expect(() => random.int(-1)).toThrow(RangeError);
    expect(() => random.int(1.5)).toThrow(RangeError);
    expect(() => random.pick([])).toThrow(RangeError);
  });
});
