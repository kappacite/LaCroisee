import { describe, expect, it } from 'vitest';
import { createTestMatch } from '@webgames/sdk/testing';
import game from './rules.js';

const play = (cells: number[]) => {
  const m = createTestMatch(game, { players: 2 });
  cells.forEach((c, i) => m.act(String(i % 2), 'place', { cell: c }));
  return m;
};

describe('tictactoe', () => {
  it('row win for player 0', () => {
    const m = play([0, 3, 1, 4, 2]);
    expect(m.result?.winners).toEqual(['0']);
    expect(m.tryAct('1', 'place', { cell: 8 }).ok).toBe(false);
  });

  it('occupied cell is INVALID_MOVE', () => {
    const m = play([0]);
    const r = m.tryAct('1', 'place', { cell: 0 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('INVALID_MOVE');
    expect(m.active).toEqual(['1']);
  });

  it('draw has empty winners', () => {
    const m = play([0, 1, 2, 4, 3, 5, 7, 6, 8]);
    expect(m.result).toEqual({ winners: [] });
  });

  it('log holds played actions; legalActions = empty cells', () => {
    const m = play([4, 0]);
    expect(m.log).toEqual([
      { player: '0', name: 'place', payload: { cell: 4 } },
      { player: '1', name: 'place', payload: { cell: 0 } },
    ]);
    expect(game.legalActions?.(m.state, '0')).toHaveLength(7);
  });
});
