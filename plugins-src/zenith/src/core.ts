import type { PlayerId, Random } from '@webgames/sdk';

export type Face = 'soleil' | 'courrier' | 'corde' | 'nuage';
export type Kind = 'calme' | 'vent' | 'courrier' | 'bourrasque' | 'larguer' | 'grappin' | 'troc' | 'tempete' | 'alize' | 'tourbillon' | 'abordage' | 'grandLargage';

export const FACES: readonly Face[] = ['soleil', 'soleil', 'soleil', 'courrier', 'corde', 'nuage'];

export const CARDS: Record<Kind, { name: string; cost: 0 | 1 | 2 | 3; text: string }> = {
  calme: { name: 'Calme plat', cost: 0, text: 'Un adversaire saute son prochain tour.' },
  vent: { name: 'Vent tournant', cost: 0, text: 'Le sens de jeu s’inverse, et vous rejouez un tour.' },
  courrier: { name: 'Courrier express', cost: 1, text: 'Piochez 3 cartes.' },
  bourrasque: { name: 'Bourrasque', cost: 1, text: 'Un adversaire n’a le droit de garder qu’une seule carte.' },
  larguer: { name: 'Larguer un sac', cost: 1, text: 'Retirez 1 de vos dés (interdit après 2 Cordes ou plus).' },
  grappin: { name: 'Grappin', cost: 1, text: 'Prenez une carte au hasard à un adversaire.' },
  troc: { name: 'Troc', cost: 2, text: 'Échangez toute votre main avec un adversaire.' },
  tempete: { name: 'Tempête', cost: 2, text: 'Les autres joueurs ne gardent que 2 cartes.' },
  alize: { name: 'Alizé', cost: 2, text: 'Tout le monde passe sa main au voisin du côté choisi.' },
  tourbillon: { name: 'Tourbillon', cost: 2, text: 'Tout le monde passe ses dés au voisin du côté choisi.' },
  abordage: { name: 'Abordage', cost: 3, text: 'Échangez tous vos dés avec un adversaire.' },
  grandLargage: { name: 'Grand largage', cost: 3, text: 'Retirez 2 de vos dés.' },
};

export const deck = (): Kind[] => (Object.keys(CARDS) as Kind[]).flatMap((k) => [k, k, k]);

export const roll = (n: number, random: Random): Face[] => Array.from({ length: n }, () => FACES[random.int(FACES.length)]!);

export const count = (faces: Face[], f: Face): number => faces.filter((x) => x === f).length;

export interface Pile { draw: Kind[]; discard: Kind[] }

/** Pioche 1 carte : pioche vide → défausse mélangée devient la pioche. Retourne null si les deux sont vides. */
export function drawOne(p: Pile, random: Random): Kind | null {
  if (p.draw.length === 0) {
    p.draw = random.shuffle(p.discard);
    p.discard = [];
  }
  return p.draw.shift() ?? null;
}

export function neighbour(seats: PlayerId[], p: PlayerId, dir: 'gauche' | 'droite'): PlayerId {
  const n = seats.length;
  return seats[(seats.indexOf(p) + (dir === 'gauche' ? 1 : n - 1)) % n]!;
}
