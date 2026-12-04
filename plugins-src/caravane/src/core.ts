import type { PlayerId, Random } from '@webgames/sdk';

export type Suit = 'safran' | 'indigo' | 'the' | 'sel' | 'etoile';
export interface Card { s: Suit; v: number }
export type Seat = PlayerId | 'fantome';
export interface Pile { top: Card | null; under: Card | null } // under jamais envoyé aux joueurs
export interface Play { seat: Seat; card: Card }

const GOODS: Suit[] = ['safran', 'indigo', 'the', 'sel'];
const NAMES: Record<Suit, string> = { safran: 'Safran', indigo: 'Indigo', the: 'Thé', sel: 'Sel', etoile: 'Étoile' };

export const sameCard = (a: Card, b: Card): boolean => a.s === b.s && a.v === b.v;
export const suitName = (s: Suit): string => NAMES[s];
export const cardName = (c: Card): string => `${NAMES[c.s]} ${c.v}`;

export function deck(): Card[] {
  const cards: Card[] = [];
  for (const s of GOODS) for (let v = 1; v <= 9; v++) cards.push({ s, v });
  for (let v = 1; v <= 4; v++) cards.push({ s: 'etoile', v });
  return cards;
}

const TRICKS: Record<number, number> = { 2: 13, 3: 13, 4: 10, 5: 8 };

export function deal(players: PlayerId[], random: Random) {
  const n = players.length;
  const cards = random.shuffle(deck());
  const start = random.int(n);
  const humans = Array.from({ length: n }, (_, i) => players[(start + i) % n]!);
  const hands: Record<string, Card[]> = Object.fromEntries(players.map((p) => [p, [] as Card[]]));
  const piles: Pile[] = [];
  // 2 j : 26 cartes aux humains, 14 au fantôme (7 piles : under = impaires, top = paires)
  const dealt = n === 2 ? 26 : 40;
  for (let i = 0; i < dealt; i++) hands[humans[i % n]!]!.push(cards[i]!);
  if (n === 2) for (let i = 26; i < 40; i += 2) piles.push({ under: cards[i]!, top: cards[i + 1]! });
  const seats: Seat[] = n === 2 ? [...humans, 'fantome'] : humans;
  const holds = (p: PlayerId) => hands[p]!.some((c) => sameCard(c, { s: 'etoile', v: 4 }));
  const chef = players.find(holds) ?? random.pick(players);
  return { seats, hands, piles, chef, tricks: TRICKS[n]! };
}

export const visible = (piles: Pile[]): Card[] => piles.flatMap((p) => (p.top ? [p.top] : []));

export function playable(hand: Card[], led: Suit | null): Card[] {
  if (!led) return hand;
  const follow = hand.filter((c) => c.s === led);
  return follow.length ? follow : hand;
}

export function trickWinner(plays: Play[]): number {
  const led = plays[0]!.card.s;
  const trump = plays.some((p) => p.card.s === 'etoile');
  const suit = trump ? 'etoile' : led;
  let best = -1;
  plays.forEach((p, i) => {
    if (p.card.s === suit && (best < 0 || p.card.v > plays[best]!.card.v)) best = i;
  });
  return best;
}

export function playFromPiles(piles: Pile[], card: Card): void {
  const pile = piles.find((p) => p.top && sameCard(p.top, card));
  if (!pile) throw new Error('carte absente des piles');
  pile.top = pile.under;
  pile.under = null;
}
