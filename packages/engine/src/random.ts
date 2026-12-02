export type RngState = [number, number, number, number];

export interface Random {
  int(maxExclusive: number): number;
  float(): number;
  shuffle<T>(items: readonly T[]): T[];
  pick<T>(items: readonly T[]): T;
}

/** cyrb128: hashes a string to 4 uint32. */
export function seedToRngState(seed: string): RngState {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < seed.length; i++) {
    const k = seed.charCodeAt(i);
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

/** sfc32 over a copy of `initial`; `state()` returns a serializable snapshot. */
export function createRandom(initial: RngState): { random: Random; state(): RngState } {
  let [a, b, c, d] = initial;
  const next = (): number => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return t >>> 0;
  };
  const int = (max: number): number => {
    if (!Number.isInteger(max) || max < 1 || max > 2 ** 32) {
      throw new RangeError(`int: maxExclusive must be an integer in [1, 2^32], got ${max}`);
    }
    const limit = 2 ** 32 - (2 ** 32 % max); // reject the biased tail
    let n = next();
    while (n >= limit) n = next();
    return n % max;
  };
  const random: Random = {
    int,
    float: () => next() / 2 ** 32,
    shuffle<T>(items: readonly T[]): T[] {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(i + 1);
        [out[i], out[j]] = [out[j] as T, out[i] as T];
      }
      return out;
    },
    pick<T>(items: readonly T[]): T {
      if (items.length === 0) throw new RangeError('pick: empty array');
      return items[int(items.length)] as T;
    },
  };
  return { random, state: () => [a >>> 0, b >>> 0, c >>> 0, d >>> 0] };
}
