import { describe, expect, test } from 'vitest';
import { createRandom, seedToRngState } from '../src/index.js';

const make = (seed: string) => createRandom(seedToRngState(seed));

describe('random', () => {
  test('same seed → same sequence', () => {
    const a = make('abc').random;
    const b = make('abc').random;
    for (let i = 0; i < 100; i++) expect(a.float()).toBe(b.float());
  });

  // Algorithm is frozen: stored game logs depend on these exact values.
  test('golden values are frozen (changing them breaks replay of stored games)', () => {
    const st = seedToRngState('abc');
    expect(st).toEqual([1181011423, 830437656, 3964173471, 1611500297]);
    const { random } = createRandom(st);
    expect([0, 1, 2, 3, 4].map(() => random.int(2 ** 32))).toEqual([
      3622949376, 3758207813, 2049107513, 2089143386, 1389485841,
    ]);
    const xs = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    expect(make('golden').random.shuffle(xs)).toEqual([2, 7, 1, 5, 3, 6, 0, 9, 8, 4]);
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
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(random.pick(items));
    expect([...seen].sort()).toEqual(items);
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
