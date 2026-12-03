export type Color = 'rouge' | 'bleu' | 'jaune' | 'vert';
export type Value =
  | '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9'
  | 'passe' | 'demi-tour' | '+2' | 'joker' | 'joker+4';
/** color null <=> joker / joker+4 */
export interface Card { id: number; color: Color | null; value: Value }

export const COLORS: readonly Color[] = ['rouge', 'bleu', 'jaune', 'vert'];
const DOUBLED: readonly Value[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'passe', 'demi-tour', '+2'];

/** 108 cards; ids 0..107 are stable (same order every call). */
export function buildDeck(): Card[] {
  const values: [Color | null, Value][] = [];
  for (const color of COLORS) {
    values.push([color, '0']);
    for (const v of DOUBLED) values.push([color, v], [color, v]);
  }
  for (const v of ['joker', 'joker+4'] as const) for (let i = 0; i < 4; i++) values.push([null, v]);
  return values.map(([color, value], id) => ({ id, color, value }));
}

export function canPlay(card: Card, top: Card, current: Color): boolean {
  return card.color === null || card.color === current || card.value === top.value;
}

export function points(card: Card): number {
  if (card.color === null) return 50;
  return /^\d$/.test(card.value) ? Number(card.value) : 20;
}

export function isDigit(card: Card): boolean {
  return /^\d$/.test(card.value);
}
