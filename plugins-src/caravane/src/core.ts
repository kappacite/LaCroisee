import type { PlayerId, Random } from '@webgames/sdk';
import type { Mission, Rule, Token } from './missions.ts';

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

export interface Contract { card: Card; token: Token | null; owner: Seat | null; doneAt: number | null } // doneAt = n° de pli
export interface Trick { leader: Seat; plays: Play[]; winner: Seat | null }
// contract : index du contrat en cause, s'il y en a un
export type Outcome = { status: 'continue' } | { status: 'win' } | { status: 'fail'; reason: string; contract?: number };
export interface Table { // ce que la vérification lit ; tricks = plis terminés, le dernier vient de se finir
  seats: Seat[]; chef: PlayerId; contracts: Contract[]; tricks: Trick[];
  totalTricks: number; souffrant: Seat | null; porteur: Seat | null;
}

const CIRE = ['1', '2', '3', '4', '5'];
const CUIVRE = ['›', '››', '›››', '››››'];

// faute de sceau du contrat x, livré au pli i (les doneAt de ce pli sont déjà posés)
function sealFault(x: Contract, i: number, all: Contract[]): string | null {
  const tok = x.token;
  if (!tok) return null;
  const same = all.filter((y) => y !== x && y.doneAt === i);
  if (tok === 'Ω') return all.some((y) => y.doneAt === null) || same.length ? 'Le sceau Ω n’est pas la dernière livraison.' : null;
  const seq = CIRE.includes(tok) ? CIRE : CUIVRE;
  const r = seq.indexOf(tok);
  const tied = same.find((y) => y.token && seq.includes(y.token));
  if (tied) {
    const [a, b] = [tok, tied.token!].sort((p, q) => seq.indexOf(p) - seq.indexOf(q));
    return `Les sceaux ${a} et ${b} sont livrés dans le même pli.`;
  }
  const lower = all.find((y) => y.doneAt === null && y.token && seq.indexOf(y.token) >= 0 && seq.indexOf(y.token) < r);
  if (lower) return `Le sceau ${tok} est livré avant le sceau ${lower.token}.`;
  // cire : position = 1 + livraisons des plis strictement antérieurs (un même pli = même position)
  if (seq === CIRE && all.filter((y) => y.doneAt !== null && y.doneAt < i).length !== r) {
    return `Le sceau ${tok} n’est pas la livraison n°${tok}.`;
  }
  return null;
}

export function settleTrick(
  t: Table, m: Mission, name: (s: Seat) => string = (s) => (s === 'fantome' ? 'Fantôme' : s),
): Outcome {
  const fail = (reason: string, x?: Contract): Outcome =>
    (x ? { status: 'fail', reason, contract: t.contracts.indexOf(x) } : { status: 'fail', reason });
  const i = t.tricks.length - 1;
  const trick = t.tricks[i]!;
  const w = trick.winner!;
  const inTrick = (c: Card) => trick.plays.some((p) => sameCard(p.card, c));
  const last = i === t.totalTricks - 1;
  const won = (s: Seat) => t.tricks.filter((x) => x.winner === s).length;
  const chefWon = won(t.chef);
  const remaining = t.totalTricks - 1 - i;
  const rule = <K extends Rule['k']>(k: K) => m.rules.find((r) => r.k === k) as (Rule & { k: K }) | undefined;

  // (1) livraisons
  const here = t.contracts.filter((x) => inTrick(x.card));
  for (const x of here) if (x.owner === w) x.doneAt = i;
  const stolen = here.find((x) => x.owner !== w);
  if (stolen) return fail(`${name(w)} a remporté ${cardName(stolen.card)}, promis à ${stolen.owner ? name(stolen.owner) : 'personne'}.`, stolen);

  // (2) sceaux
  for (const x of here) {
    const f = sealFault(x, i, t.contracts);
    if (f) return fail(f, x);
  }
  // cire : le sceau k doit être la livraison n°k ; trop de livraisons déjà faites → échec certain
  const delivered = t.contracts.filter((x) => x.doneAt !== null).length;
  const late = t.contracts.find((x) => x.doneAt === null && x.token && CIRE.includes(x.token) && delivered > CIRE.indexOf(x.token));
  if (late) return fail(`Le sceau ${late.token} ne peut plus être la livraison n°${late.token}.`, late);

  // (3) règles spéciales
  const winCard = trick.plays.find((p) => p.seat === w)!.card;
  const exact = rule('chefExactement');
  const before = rule('aucuneLivraisonAvant');
  const banned = rule('pasGagnant');
  if (rule('souffrant') && w === t.souffrant) return fail(`${name(w)} est souffrant et a remporté un pli.`);
  if (rule('chefSansRien') && w === t.chef) return fail(`Le chef ${name(t.chef)} a remporté un pli.`);
  if (rule('chefAuPlusUn') && chefWon > 1) return fail(`Le chef ${name(t.chef)} a remporté plus d’un pli.`);
  if (exact && chefWon > exact.n) return fail(`Le chef ${name(t.chef)} a remporté plus de ${exact.n} plis.`);
  if (rule('premierParEtoile') && i === 0 && winCard.s !== 'etoile') {
    return fail(`Le premier pli est remporté par ${cardName(winCard)}, pas par une étoile.`);
  }
  if (banned?.cards.some((c) => sameCard(c, winCard))) return fail(`Un pli est remporté par ${cardName(winCard)}.`);
  if (before && i < before.n && here.length) return fail(`${cardName(here[0]!.card)} est apparu pendant les ${before.n} premiers plis.`, here[0]);
  if (rule('premierEtDernier') && t.porteur && w !== t.porteur && (i === 0 || last)) {
    return fail(`${name(t.porteur)} n’a pas remporté le ${i === 0 ? 'premier' : 'dernier'} pli.`);
  }

  // (4) échec certain
  const each = rule('chacunUnPli');
  const empty = t.seats.filter((s) => won(s) === 0).length;
  if (each && empty > remaining) return fail('Plus assez de plis pour que chacun en remporte un.');
  if (exact && chefWon + remaining < exact.n) return fail(`Le chef ${name(t.chef)} ne peut plus remporter exactement ${exact.n} plis.`);

  // (5) réussite
  const ok = t.contracts.every((x) => x.doneAt !== null) && (!each || empty === 0)
    && (!exact || chefWon === exact.n) && (!rule('premierEtDernier') || last);
  if (ok) return { status: 'win' };

  // (6)
  return last ? fail('Plis épuisés.') : { status: 'continue' };
}

export type LanternPos = 'haut' | 'milieu' | 'bas';
export interface Lantern { card: Card; pos: LanternPos | null } // pos null = vent de sable

export function lanternOptions(hand: Card[], card: Card): LanternPos[] {
  if (card.s === 'etoile' || !hand.some((x) => sameCard(x, card))) return [];
  const vs = hand.filter((x) => x.s === card.s).map((x) => x.v);
  if (vs.length === 1) return ['milieu'];
  const out: LanternPos[] = [];
  if (card.v === Math.max(...vs)) out.push('haut');
  if (card.v === Math.min(...vs)) out.push('bas');
  return out;
}

// nextTrick = index 0-based du prochain pli ; silenceAvant n : lanterne permise dès le n-ième pli
export function lanternAllowed(m: Mission, nextTrick: number): boolean {
  return m.rules.every((r) => r.k !== 'silenceAvant' || nextTrick + 1 >= r.n);
}

// passTargets(seats, dir)[p] = le joueur à qui p donne sa carte ; gauche = suivant dans seats, droite = précédent
export function passTargets(seats: PlayerId[], dir: 'gauche' | 'droite'): Record<PlayerId, PlayerId> {
  const d = dir === 'gauche' ? 1 : seats.length - 1;
  return Object.fromEntries(seats.map((p, i) => [p, seats[(i + d) % seats.length]!]));
}
