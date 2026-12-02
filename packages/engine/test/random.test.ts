import { describe, expect, test } from 'vitest';
import { createRandom, seedToRngState } from '../src/index.js';

const make = (seed: string) => createRandom(seedToRngState(seed));

describe('random', () => {
  test('same seed → same sequence', () => {
    const a = make('abc').random;
    const b = make('abc').random;
    for (let i = 0; i < 100; i++) expect(a.float()).toBe(b.float());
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
    expect([...out].sort()).toEqual(input);
  });

  test('invalid arguments throw RangeError', () => {
    const { random } = make('x');
    expect(() => random.int(0)).toThrow(RangeError);
    expect(() => random.int(-1)).toThrow(RangeError);
    expect(() => random.int(1.5)).toThrow(RangeError);
    expect(() => random.pick([])).toThrow(RangeError);
  });
});
