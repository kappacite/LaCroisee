import { describe, expect, it } from 'vitest';
import { createTestMatch } from '../src/testing.js';
import game from './fixtures/tictactoe/src/rules.js';

describe('createTestMatch', () => {
  it('act throws with code and message', () => {
    const m = createTestMatch(game, { players: 2 });
    expect(() => m.act('1', 'place', { cell: 0 })).toThrow(/NOT_ACTIVE/);
  });

  it('tryAct does not advance on failure; log only successes', () => {
    const m = createTestMatch(game, { players: 2 });
    m.act('0', 'place', { cell: 0 });
    expect(m.tryAct('1', 'place', { cell: 0 }).ok).toBe(false);
    expect(m.match.seq).toBe(1);
    expect(m.log).toHaveLength(1);
    expect(m.tryAct('1', 'place', { cell: 1 }).ok).toBe(true);
    expect(m.log).toHaveLength(2);
  });

  it('view returns a PlayerView', () => {
    const m = createTestMatch(game, { players: 2 });
    expect(m.view('1')).toMatchObject({ me: '1', active: ['0'], seq: 0 });
  });

  it('default seed makes harnesses identical', () => {
    const a = createTestMatch(game, { players: 2 });
    const b = createTestMatch(game, { players: 2 });
    expect(a.match).toEqual(b.match);
  });
});
