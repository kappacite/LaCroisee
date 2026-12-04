import type { PlayerId, Random } from '@webgames/sdk';

export type Color = 'noir' | 'blanc';
export interface Card { v: number; c: Color }
export interface Placed { card: Card; player: PlayerId | null; rank: number; faceUp: boolean } // rocher : player null, rank 0
export type Constraint =
  | { k: 'count' | 'countMin' | 'countMax'; n: number }
  | { k: 'sum'; min: number; max: number }
  | { k: 'order'; rank: number } // 1..12
  | { k: 'color' | 'hasColor'; color: Color }
  | { k: 'colorMax'; color: Color; n: number }
  | { k: 'parity' | 'sumParity'; parity: 'even' | 'odd' }
  | { k: 'maxValue' | 'minValue' | 'contains'; v: number }
  | { k: 'sameCount'; palier: number }
  | { k: 'closest'; v: number }
  | { k: 'colorEven' | 'double' | 'everyPlayer' | 'onePlayer' | 'samePrev' | 'holdsMax' | 'holdsMin' };
export type Mod =
  | { k: 'descente' | 'arete' | 'silence' | 'vent' | 'eboulement' | 'bivouac' }
  | { k: 'rocher' | 'brouillard'; palier: number };
export interface Scenario { id: string; mountain: number; level: number; constraints: Constraint[][]; mods: Mod[] }
export interface Failure { palier: number | null; label: string }
export interface Evaluation { win: boolean; failures: Failure[] }

export const hasMod = (sc: Scenario, k: Mod['k']): boolean => sc.mods.some((m) => m.k === k);
export const palierCount = (sc: Scenario): number => (hasMod(sc, 'eboulement') ? 5 : 6);

const sumOf = (p: Placed[]): number => p.reduce((s, x) => s + x.card.v, 0);
const countColor = (p: Placed[], c: Color): number => p.filter((x) => x.card.c === c).length;
const parityOf = (n: number): 'even' | 'odd' => (n % 2 === 0 ? 'even' : 'odd');
const colorName = (c: Color): string => (c === 'noir' ? 'noires' : 'blanches');
const parityName = (p: 'even' | 'odd'): string => (p === 'even' ? 'paires' : 'impaires');

export function constraintLabel(c: Constraint): string {
  switch (c.k) {
    case 'count': return `exactement ${c.n} carte${c.n > 1 ? 's' : ''}`;
    case 'countMin': return `au moins ${c.n} carte${c.n > 1 ? 's' : ''}`;
    case 'countMax': return `au plus ${c.n} carte${c.n > 1 ? 's' : ''}`;
    case 'sum': return `somme entre ${c.min} et ${c.max}`;
    case 'order': return c.rank === 1 ? 'contient la 1re carte posée' : `contient la ${c.rank}e carte posée`;
    case 'color': return `uniquement des cartes ${colorName(c.color)}`;
    case 'hasColor': return `au moins une carte ${c.color === 'noir' ? 'noire' : 'blanche'}`;
    case 'colorMax': return `au plus ${c.n} carte${c.n > 1 ? 's' : ''} ${colorName(c.color)}`;
    case 'colorEven': return 'autant de noires que de blanches';
    case 'parity': return `uniquement des valeurs ${parityName(c.parity)}`;
    case 'sumParity': return `somme ${c.parity === 'even' ? 'paire' : 'impaire'}`;
    case 'maxValue': return `aucune carte au-dessus de ${c.v}`;
    case 'minValue': return `aucune carte en dessous de ${c.v}`;
    case 'contains': return `contient un ${c.v}`;
    case 'double': return 'contient deux cartes de même valeur';
    case 'everyPlayer': return 'au moins une carte de chaque joueur';
    case 'onePlayer': return 'toutes les cartes du même joueur';
    case 'samePrev': return 'somme égale à celle du palier précédent';
    case 'sameCount': return `autant de cartes que P${c.palier + 1}`;
    case 'closest': return `la somme la plus proche de ${c.v}`;
    case 'holdsMax': return 'contient la plus haute valeur du plateau';
    case 'holdsMin': return 'contient la plus basse valeur du plateau';
  }
}

export function satisfied(c: Constraint, i: number, board: Placed[][], players: PlayerId[]): boolean {
  const p = board[i] ?? [];
  const vals = p.map((x) => x.card.v);
  switch (c.k) {
    case 'count': return p.length === c.n;
    case 'countMin': return p.length >= c.n;
    case 'countMax': return p.length <= c.n;
    case 'sum': { const s = sumOf(p); return s >= c.min && s <= c.max; }
    case 'order': return p.some((x) => x.rank === c.rank);
    case 'color': return p.every((x) => x.card.c === c.color);
    case 'hasColor': return countColor(p, c.color) >= 1;
    case 'colorMax': return countColor(p, c.color) <= c.n;
    case 'colorEven': return p.length >= 2 && countColor(p, 'noir') === countColor(p, 'blanc');
    case 'parity': return vals.every((v) => parityOf(v) === c.parity);
    case 'sumParity': return parityOf(sumOf(p)) === c.parity;
    case 'maxValue': return vals.every((v) => v <= c.v);
    case 'minValue': return vals.every((v) => v >= c.v);
    case 'contains': return vals.includes(c.v);
    case 'double': return new Set(vals).size < vals.length;
    case 'everyPlayer': {
      const who = new Set(p.map((x) => x.player));
      return players.every((pl) => who.has(pl));
    }
    case 'onePlayer': return new Set(p.filter((x) => x.player !== null).map((x) => x.player)).size <= 1;
    case 'samePrev': return i > 0 && sumOf(p) === sumOf(board[i - 1] ?? []);
    case 'sameCount': return p.length === (board[c.palier] ?? []).length;
    case 'closest': {
      const d = Math.abs(sumOf(p) - c.v);
      return board.every((q, j) => j === i || Math.abs(sumOf(q) - c.v) >= d);
    }
    case 'holdsMax': return vals.includes(Math.max(...board.flat().map((x) => x.card.v)));
    case 'holdsMin': return vals.includes(Math.min(...board.flat().map((x) => x.card.v)));
  }
}

export function evaluate(board: Placed[][], sc: Scenario, players: PlayerId[]): Evaluation {
  const failures: Failure[] = [];
  const n = palierCount(sc);
  const desc = hasMod(sc, 'descente');
  const arete = hasMod(sc, 'arete');
  for (let i = 0; i < n; i++) {
    if ((board[i] ?? []).length === 0) failures.push({ palier: i, label: `P${i + 1} : palier vide` });
  }
  // Ordre : échec porté par le palier le plus haut de la paire (index i).
  for (let i = 1; i < n; i++) {
    const a = sumOf(board[i - 1] ?? []);
    const s = sumOf(board[i] ?? []);
    if (desc ? s > a : s < a) {
      failures.push({ palier: i, label: `P${i} et P${i + 1} : sommes ${desc ? 'non décroissantes' : 'non croissantes'}` });
    } else if (arete && s === a) {
      failures.push({ palier: i, label: `P${i} et P${i + 1} : sommes égales (arête)` });
    }
  }
  for (let i = 0; i < n; i++) {
    for (const c of sc.constraints[i] ?? []) {
      if (!satisfied(c, i, board, players)) failures.push({ palier: i, label: `P${i + 1} : ${constraintLabel(c)}` });
    }
  }
  return { win: failures.length === 0, failures };
}

export interface Round {
  scenario: string; players: PlayerId[];
  hands: Record<PlayerId, Card[]>; // triées (v puis noir avant blanc)
  board: Placed[][]; placed: number; // cartes de joueurs posées (0..12)
  turn: PlayerId | null; // null = premier joueur libre
  hintsUsed: number; budget: number;
  shown: Record<PlayerId, Card | null>; // bivouac
  revealed: number; // cartes retournées pendant la révélation
  evaluation: Evaluation | null; // calculée à la 12e pose
}

const byCard = (a: Card, b: Card): number => a.v - b.v || (a.c === b.c ? 0 : a.c === 'noir' ? -1 : 1);

export function newRound(sc: Scenario, players: PlayerId[], budget: number, random: Random): Round {
  const deck: Card[] = [];
  for (let v = 1; v <= 12; v++) deck.push({ v, c: 'noir' }, { v, c: 'blanc' });
  const mixed = random.shuffle(deck);
  const hands: Record<PlayerId, Card[]> = {};
  const shown: Record<PlayerId, Card | null> = {};
  for (const p of players) { hands[p] = []; shown[p] = null; }
  for (let i = 0; i < 12; i++) hands[players[i % players.length] as PlayerId]!.push(mixed[i] as Card);
  for (const p of players) hands[p]!.sort(byCard);
  const board: Placed[][] = Array.from({ length: palierCount(sc) }, () => []);
  const rock = sc.mods.find((m) => m.k === 'rocher');
  if (rock && rock.k === 'rocher') board[rock.palier]!.push({ card: mixed[12] as Card, player: null, rank: 0, faceUp: true });
  return { scenario: sc.id, players: [...players], hands, board, placed: 0, turn: null, hintsUsed: 0, budget, shown, revealed: 0, evaluation: null };
}

export function fogged(r: Round, sc: Scenario, palier: number): boolean {
  return r.placed < 6 && sc.mods.some((m) => m.k === 'brouillard' && m.palier === palier);
}

export function nextTurn(players: PlayerId[], from: PlayerId, sc: Scenario): PlayerId {
  const n = players.length;
  const i = players.indexOf(from);
  return players[(i + (hasMod(sc, 'vent') ? -1 : 1) + n) % n] as PlayerId;
}

function publicRefusal(r: Round, sc: Scenario, player: PlayerId, palier: number): string | null {
  const dest = r.board[palier] as Placed[];
  const visible = (q: number): Constraint[] => (fogged(r, sc, q) ? [] : (sc.constraints[q] ?? []));
  for (const c of visible(palier)) {
    if ((c.k === 'count' || c.k === 'countMax') && dest.length + 1 > c.n) {
      return `P${palier + 1} : ${c.k === 'count' ? `exactement ${c.n} carte${c.n > 1 ? 's' : ''}` : constraintLabel(c)}, déjà atteint.`;
    }
    if (c.k === 'onePlayer' && dest.some((x) => x.player !== null && x.player !== player)) {
      return `P${palier + 1} : ${constraintLabel(c)}, une autre personne y a déjà posé.`;
    }
  }
  const rank = r.placed + 1;
  for (let q = 0; q < r.board.length; q++) {
    if (q === palier) continue;
    for (const c of visible(q)) {
      if (c.k === 'order' && c.rank === rank) return `P${q + 1} : ${constraintLabel(c)}, cette carte doit y aller.`;
    }
  }
  const empty = r.board.filter((p, q) => (q === palier ? false : p.length === 0)).length;
  if (empty > 12 - r.placed - 1) return 'Trop de paliers resteraient vides pour les cartes restantes.';
  return null;
}

export function checkPlacement(r: Round, sc: Scenario, player: PlayerId, card: number, palier: number, faceUp: boolean): string | null {
  if (r.placed >= 12) return 'La manche est terminée.';
  if (r.turn !== null && r.turn !== player) return "Ce n'est pas votre tour.";
  const hand = Object.hasOwn(r.hands, player) ? r.hands[player] : undefined;
  if (!hand || !Number.isInteger(card) || card < 0 || card >= hand.length) return 'Carte inconnue.';
  if (!Number.isInteger(palier) || palier < 0 || palier >= r.board.length) return 'Palier inconnu.';
  if (faceUp && r.hintsUsed >= r.budget) return "Plus d'indice disponible.";
  const reason = publicRefusal(r, sc, player, palier);
  if (reason === null) return null;
  // Jamais de blocage : si aucun palier n'est accepté, la manche est perdue d'avance, on laisse poser.
  for (let q = 0; q < r.board.length; q++) if (publicRefusal(r, sc, player, q) === null) return reason;
  return null;
}

export function place(r: Round, sc: Scenario, player: PlayerId, card: number, palier: number, faceUp: boolean): void {
  const [c] = (r.hands[player] as Card[]).splice(card, 1);
  r.placed++;
  (r.board[palier] as Placed[]).push({ card: c as Card, player, rank: r.placed, faceUp });
  if (faceUp) r.hintsUsed++;
  if (r.placed >= 12) {
    r.turn = null;
    r.evaluation = evaluate(r.board, sc, r.players);
  } else r.turn = nextTurn(r.players, player, sc);
}
