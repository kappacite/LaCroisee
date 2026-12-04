import { describe, expect, it } from 'vitest';
import { simulate } from '@webgames/sdk/simulate';
import type { GameDefinition } from '@webgames/sdk';
import rules from './rules.js';

const game = rules as unknown as GameDefinition<unknown, unknown>;

describe('simulation', () => {
  it('100 random games all finish', () => {
    const records = [...simulate(game, { plugin: { id: 'caravane', version: '0.1.0' }, games: 100, players: 2, seed: 'sim' })];
    expect(records).toHaveLength(100);
    for (const r of records) expect(r.result.winners).toHaveLength(1);
  });
});
