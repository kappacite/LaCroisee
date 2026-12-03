import { defineGame, z } from '@webgames/sdk';

// Starting point: a counter game. First player to reach 3 points wins.
// NOTE: for hidden-information games, playerView MUST strip every secret
// (other players' hands, deck order...) -- it is the only thing clients see.
interface State {
  scores: Record<string, number>;
}
export type View = State;

export default defineGame({
  setup: (ctx): State => ({ scores: Object.fromEntries(ctx.players.map((p) => [p, 0])) }),
  actions: {
    score: {
      schema: z.object({}),
      apply(s, _payload, ctx) {
        s.scores[ctx.player] = (s.scores[ctx.player] ?? 0) + 1;
        ctx.setActive([ctx.nextPlayer(ctx.player)]);
      },
    },
  },
  playerView: (s) => s,
  endIf(s) {
    const w = Object.entries(s.scores).find(([, n]) => n >= 3);
    return w ? { winners: [w[0]] } : undefined;
  },
  // Exhaustive: every move the player may make now (required by `simulate`). Keep it in sync with `apply`.
  legalActions: () => [{ name: 'score', payload: {} }],
});
