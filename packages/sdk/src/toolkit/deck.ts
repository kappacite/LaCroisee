import type { PlayerId, Random } from '@webgames/engine';

export interface Pile<C> { draw: C[]; discard: C[] }

/** Deals round-robin from index 0. Does not shuffle; does not mutate `cards`. */
export function deal<C>(
  cards: readonly C[],
  players: readonly PlayerId[],
  count: number,
): { hands: Record<PlayerId, C[]>; rest: C[] } {
  if (!Number.isInteger(count) || count < 0) throw new RangeError(`invalid count: ${count}`);
  const total = count * players.length;
  if (total > cards.length) throw new RangeError(`cannot deal ${total} cards from ${cards.length}`);
  const hands: Record<PlayerId, C[]> = {};
  for (const p of players) hands[p] = [];
  for (let i = 0; i < total; i++) hands[players[i % players.length]!]!.push(cards[i]!);
  return { hands, rest: cards.slice(total) };
}

/** Draws from the end of `pile.draw`; mutates `pile`. Returns fewer than n if exhausted. */
export function drawCards<C>(pile: Pile<C>, n: number, random: Random, keepOnDiscard = 1): C[] {
  const out: C[] = [];
  while (out.length < n) {
    if (pile.draw.length === 0) {
      const cut = Math.max(0, pile.discard.length - keepOnDiscard);
      if (cut === 0) break;
      pile.draw = random.shuffle(pile.discard.slice(0, cut));
      pile.discard = pile.discard.slice(cut);
    }
    out.push(pile.draw.pop()!);
  }
  return out;
}
