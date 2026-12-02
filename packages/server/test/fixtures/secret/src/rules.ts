import { defineGame, z, type PlayerId } from '@webgames/sdk';

// Hidden-information fixture: each player's secret must never reach the other seat's view.
interface State {
  secrets: Record<PlayerId, number>;
  guesses: { player: PlayerId; n: number }[];
  winner: PlayerId | null;
}

export default defineGame({
  setup(ctx): State {
    const secrets: Record<PlayerId, number> = {};
    for (const p of ctx.players) secrets[p] = ctx.random.int(100) + 1;
    return { secrets, guesses: [], winner: null };
  },
  actions: {
    guess: {
      schema: z.object({ n: z.number().int().min(1).max(100) }),
      apply(s, { n }, ctx) {
        s.guesses.push({ player: ctx.player, n });
        const other = ctx.nextPlayer(ctx.player);
        if (s.secrets[other] === n) s.winner = ctx.player;
        ctx.setActive([other]);
      },
    },
  },
  playerView: (s, me) => ({ mySecret: s.secrets[me] ?? 0, guesses: s.guesses }),
  endIf: (s) => (s.winner ? { winners: [s.winner] } : undefined),
});
