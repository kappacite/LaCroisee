import { deal, defineGame, drawCards, z, type ActionContext, type ActionIntent, type Pile, type PlayerId } from '@webgames/sdk';
import { buildDeck, canPlay, COLORS, isDigit, points, type Card, type Color } from './cards.js';

// Hidden information: playerView must never leak other hands or the draw pile order.
export interface State {
  hands: Record<PlayerId, Card[]>;
  pile: Pile<Card>;
  color: Color;
  direction: 1 | -1;
  phase: 'play' | 'drawn';
  drawnId: number | null;
  winner: PlayerId | null;
}

export interface View {
  hand: Card[];
  counts: Record<PlayerId, number>;
  top: Card;
  color: Color;
  direction: 1 | -1;
  drawCount: number;
  phase: 'play' | 'drawn';
  drawnId: number | null;
}

const colorSchema = z.enum(['rouge', 'bleu', 'jaune', 'vert']);
const top = (s: State): Card => s.pile.discard.at(-1)!;
const label = (c: Card): string => (c.color ? `${c.value} ${c.color}` : c.value);

function advance(s: State, ctx: ActionContext, skip = 1): void {
  ctx.setActive([ctx.nextPlayer(ctx.player, s.direction * skip)]);
}

/** play actions for one card, declined in the 4 colors for jokers */
function playIntents(c: Card): ActionIntent[] {
  return c.color === null
    ? COLORS.map((color) => ({ name: 'play', payload: { card: c.id, color } }))
    : [{ name: 'play', payload: { card: c.id } }];
}

export default defineGame({
  setup(ctx): State {
    const { hands, rest } = deal(ctx.random.shuffle(buildDeck()), ctx.players, 7);
    // flip until a digit; specials flipped meanwhile go under the draw pile
    // terminates: at most 70 cards dealt leaves >= 38, of which at most 32 are non-digits
    let first = rest.pop()!;
    while (!isDigit(first)) {
      rest.unshift(first);
      first = rest.pop()!;
    }
    return {
      hands,
      pile: { draw: rest, discard: [first] },
      color: first.color!,
      direction: 1,
      phase: 'play',
      drawnId: null,
      winner: null,
    };
  },
  actions: {
    play: {
      schema: z.object({ card: z.number().int(), color: colorSchema.optional() }),
      apply(s, { card, color }, ctx) {
        const hand = s.hands[ctx.player]!;
        const i = hand.findIndex((c) => c.id === card);
        if (i < 0) ctx.invalid("Cette carte n'est pas dans ta main");
        if (s.phase === 'drawn' && card !== s.drawnId) ctx.invalid('Tu ne peux jouer que la carte piochée');
        const c = hand[i]!;
        if (!canPlay(c, top(s), s.color)) ctx.invalid(`Cette carte ne se pose pas sur ${label(top(s))}`);
        if (c.color === null && !color) ctx.invalid('Choisis une couleur pour le joker');
        if (c.color !== null && color) ctx.invalid('Pas de couleur à choisir pour cette carte');
        hand.splice(i, 1);
        s.pile.discard.push(c);
        s.color = c.color ?? color!;
        s.phase = 'play';
        s.drawnId = null;
        // a winning +2 / joker+4 inflicts no penalty: the game simply ends
        if (hand.length === 0) {
          s.winner = ctx.player;
          return;
        }
        if (c.value === 'passe') return advance(s, ctx, 2);
        if (c.value === 'demi-tour') {
          s.direction = s.direction === 1 ? -1 : 1;
          return advance(s, ctx, ctx.players.length === 2 ? 2 : 1);
        }
        if (c.value === '+2' || c.value === 'joker+4') {
          const victim = ctx.nextPlayer(ctx.player, s.direction);
          s.hands[victim]!.push(...drawCards(s.pile, c.value === '+2' ? 2 : 4, ctx.random));
          return advance(s, ctx, 2);
        }
        advance(s, ctx);
      },
    },
    draw: {
      schema: z.object({}),
      apply(s, _p, ctx) {
        if (s.phase === 'drawn') ctx.invalid('Tu as déjà pioché');
        const [c] = drawCards(s.pile, 1, ctx.random);
        if (c) s.hands[ctx.player]!.push(c);
        s.phase = 'drawn';
        s.drawnId = c?.id ?? null;
      },
    },
    pass: {
      schema: z.object({}),
      apply(s, _p, ctx) {
        if (s.phase === 'play') ctx.invalid("Pioche d'abord");
        s.phase = 'play';
        s.drawnId = null;
        advance(s, ctx);
      },
    },
  },
  playerView(s, player): View {
    const hand = s.hands[player] ?? [];
    return {
      hand,
      counts: Object.fromEntries(Object.entries(s.hands).map(([p, h]) => [p, h.length])),
      top: top(s),
      color: s.color,
      direction: s.direction,
      drawCount: s.pile.draw.length,
      phase: s.phase,
      // the drawn card sits in the drawer's hand: only they learn which one it is
      drawnId: hand.some((c) => c.id === s.drawnId) ? s.drawnId : null,
    };
  },
  endIf(s) {
    if (s.winner === null) return undefined;
    const scores = Object.fromEntries(
      Object.entries(s.hands).map(([p, h]) => [p, h.reduce((n, c) => n + points(c), 0)]),
    );
    return { winners: [s.winner], scores };
  },
  // Does not know whose turn it is (not in State): only meaningful for the active player.
  legalActions(s, player) {
    if (s.winner !== null) return [];
    const hand = s.hands[player] ?? [];
    const playable = (c: Card) => canPlay(c, top(s), s.color);
    if (s.phase === 'play') {
      return [...hand.filter(playable).flatMap(playIntents), { name: 'draw', payload: {} }];
    }
    const drawn = hand.find((c) => c.id === s.drawnId);
    return [...(drawn && playable(drawn) ? playIntents(drawn) : []), { name: 'pass', payload: {} }];
  },
});
