import { z } from 'zod';
import { defineGame } from '../../src/index.js';
import type { PlayerId } from '../../src/index.js';

export interface CounterState {
  totals: Record<PlayerId, number>;
}

export const counter = defineGame({
  setup: (ctx): CounterState => ({ totals: Object.fromEntries(ctx.players.map((p) => [p, 0])) }),
  actions: {
    add: {
      schema: z.object({ n: z.number().int().min(1).max(3) }),
      apply(draft, payload, ctx) {
        const { n } = payload;
        // @ts-expect-error payload is typed from the schema: no such field
        void payload.nope;
        if (n === 3 && draft.totals[ctx.player] === 0) ctx.invalid('cannot open with 3');
        draft.totals[ctx.player] = (draft.totals[ctx.player] ?? 0) + n;
        ctx.setActive([ctx.nextPlayer(ctx.player)]);
      },
    },
  },
  playerView: (state, player): { totals: Record<PlayerId, number | null> } => ({
    totals: Object.fromEntries(
      Object.entries(state.totals).map(([p, t]) => [p, p === player ? t : null]),
    ),
  }),
  endIf(state) {
    const winner = Object.entries(state.totals).find(([, t]) => t >= 10);
    return winner ? { winners: [winner[0]], scores: { ...state.totals } } : undefined;
  },
  legalActions: (state, player) =>
    [1, 2, 3]
      .filter((n) => !(n === 3 && state.totals[player] === 0))
      .map((n) => ({ name: 'add', payload: { n } })),
});
