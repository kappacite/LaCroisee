import { defineGame, z, type PlayerId } from '@webgames/sdk';

interface State {
  cells: (PlayerId | null)[];
}

const LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

const winnerOf = (s: State): PlayerId | undefined => {
  for (const [a, b, c] of LINES as [number, number, number][]) {
    const p = s.cells[a];
    if (p && p === s.cells[b] && p === s.cells[c]) return p;
  }
  return undefined;
};

const isOver = (s: State): boolean =>winnerOf(s) !== undefined || s.cells.every((c) => c !== null);

export default defineGame({
  setup: (): State => ({ cells: Array(9).fill(null) }),
  actions: {
    place: {
      schema: z.object({ cell: z.number().int().min(0).max(8) }),
      apply(s, { cell }, ctx) {
        if (s.cells[cell] !== null) ctx.invalid('cell already taken');
        s.cells[cell] = ctx.player;
        ctx.setActive([ctx.nextPlayer(ctx.player)]);
      },
    },
  },
  playerView: (s) => s,
  endIf(s) {
    const w = winnerOf(s);
    if (w) return { winners: [w] };
    if (s.cells.every((c) => c !== null)) return { winners: [] };
    return undefined;
  },
  legalActions(s) {
    if (isOver(s)) return [];
    return s.cells.flatMap((c, cell) => (c === null ? [{ name: 'place', payload: { cell } }] : []));
  },
});
