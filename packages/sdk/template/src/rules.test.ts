import { describe, expect, it } from 'vitest';
import { createTestMatch } from '@webgames/sdk/testing';
import game from './rules.js';

describe('rules', () => {
  it('first to 3 points wins', () => {
    const m = createTestMatch(game, { players: 2 });
    for (const p of ['0', '1', '0', '1', '0']) m.act(p, 'score', {});
    expect(m.result?.winners).toEqual(['0']);
  });
});
