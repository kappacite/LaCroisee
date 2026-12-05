// Pièces de Masques, portées du canevas de direction artistique (emblèmes, cartes, jeton de Faveur).
// Les SVG sont construits à partir de constantes et de nombres uniquement (jamais de pseudo ni de texte venu du réseau).
import { HOUSES, PERSOS, type Perso } from '../src/core.ts';

const SVGNS = 'http://www.w3.org/2000/svg';
const IVOIRE = '#F3E7D3';

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

function svg(viewBox: string, inner: string, w: number, h: number): SVGSVGElement {
  const s = document.createElementNS(SVGNS, 'svg');
  s.setAttribute('viewBox', viewBox);
  s.setAttribute('width', String(w));
  s.setAttribute('height', String(h));
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = inner;
  return s;
}

const EMBLEMES = (c: string): string[] => [
  `<path d="M12 2 L22 12 L12 22 L2 12 Z" fill="none" stroke="${c}" stroke-width="2.5"/>`,
  `<circle cx="12" cy="12" r="8" fill="none" stroke="${c}" stroke-width="2.5"/><circle cx="12" cy="12" r="3" fill="${c}"/>`,
  `<path d="M12 3 L21 20 H3 Z" fill="none" stroke="${c}" stroke-width="2.5" stroke-linejoin="round"/>`,
  `<path d="M15 3 A9 9 0 1 0 15 21 A11 11 0 0 1 15 3 Z" fill="${c}"/>`,
  `<path d="M12 2 L14.6 9.2 L22 9.3 L16 13.8 L18.2 21 L12 16.7 L5.8 21 L8 13.8 L2 9.3 L9.4 9.2 Z" fill="${c}"/>`,
];

/** Emblème de maison (forme seule, dessinée dans la couleur donnée). */
export const emblem = (house: number, size: number, color = IVOIRE): SVGSVGElement => svg('0 0 24 24', EMBLEMES(color)[house]!, size, size);

/** Pastille ronde : couleur de la maison ET emblème ; nommée pour les lecteurs d'écran. */
export function maison(house: number, size = 38): HTMLElement {
  const d = el('div', 'mq-maison');
  d.style.cssText = `width:${size}px;height:${size}px;background:${HOUSES[house]!.color}`;
  d.setAttribute('role', 'img');
  d.setAttribute('aria-label', `Maison ${HOUSES[house]!.name}`);
  d.append(emblem(house, Math.round(size * 0.52)));
  return d;
}

const ICONES: Record<Perso, string> = {
  duelliste: '<path d="M8 36 L36 8 M30 8 H36 V14 M10 28 L16 34" fill="none" stroke="#5A1628" stroke-width="3" stroke-linecap="round"/>',
  garde: '<path d="M22 5 L35 10 V22 C35 31 28 37 22 40 C16 37 9 31 9 22 V10 Z" fill="none" stroke="#5A1628" stroke-width="3" stroke-linejoin="round"/>',
  espionne: '<path d="M4 22 C10 12 34 12 40 22 C34 32 10 32 4 22 Z" fill="none" stroke="#5A1628" stroke-width="3" stroke-linejoin="round"/><circle cx="22" cy="22" r="4" fill="#5A1628"/>',
  pretendant: '<path d="M18 12 L22 6 L26 12 L22 16 Z" fill="none" stroke="#5A1628" stroke-width="3" stroke-linejoin="round"/><circle cx="22" cy="28" r="9" fill="none" stroke="#5A1628" stroke-width="3"/>',
  comtesse: '<path d="M8 30 L14 14 L22 24 L30 14 L36 30 Z" fill="none" stroke="#5A1628" stroke-width="3" stroke-linejoin="round"/><path d="M8 34 H36" stroke="#5A1628" stroke-width="3"/>',
  comedien: '<path d="M10 10 H34 V22 C34 30 28 36 22 36 C16 36 10 30 10 22 Z" fill="none" stroke="#5A1628" stroke-width="3" stroke-linejoin="round"/><path d="M16 18 H18 M26 18 H28 M16 26 C20 31 24 31 28 26" fill="none" stroke="#5A1628" stroke-width="3" stroke-linecap="round"/>',
  poison: '<path d="M16 6 H28 M18 6 V14 L10 34 A4 4 0 0 0 14 38 H30 A4 4 0 0 0 34 34 L26 14 V6" fill="none" stroke="#5A1628" stroke-width="3" stroke-linejoin="round"/><path d="M14 28 H30" stroke="#5A1628" stroke-width="3"/>',
  decret: '<path d="M10 8 H34 V36 L22 30 L10 36 Z" fill="none" stroke="#5A1628" stroke-width="3" stroke-linejoin="round"/><path d="M16 16 H28 M16 22 H26" stroke="#5A1628" stroke-width="2.5" stroke-linecap="round"/>',
  traquenard: '<path d="M22 6 C14 6 10 12 10 18 C10 26 22 38 22 38 C22 38 34 26 34 18 C34 12 30 6 22 6 Z" fill="none" stroke="#5A1628" stroke-width="3"/><path d="M16 18 L28 18" stroke="#5A1628" stroke-width="3" stroke-linecap="round"/>',
  complot: '<circle cx="16" cy="22" r="10" fill="none" stroke="#5A1628" stroke-width="3"/><circle cx="28" cy="22" r="10" fill="none" stroke="#5A1628" stroke-width="3"/>',
};
export const icone = (p: Perso, size: number): SVGSVGElement => svg('0 0 44 44', ICONES[p], size, size);

/** Jeton de Faveur : disque or ; `n` = quantité, absent = lettre « F ». */
export function jeton(n?: number): HTMLElement {
  return el('span', 'mq-jeton', n === undefined ? 'F' : String(n));
}

/** Carte face visible. `grande` = main (136×196, avec texte) ; sinon cortège (76×108). */
export function face(p: Perso, house: number, grande: boolean): HTMLElement {
  const d = el('div', `mq-carte mq-face${grande ? ' mq-grande' : ''}`);
  d.style.borderColor = HOUSES[house]!.color;
  const c = el('span', 'mq-coin');
  c.append(emblem(house, grande ? 18 : 14, HOUSES[house]!.color));
  d.append(c, icone(p, grande ? 54 : 30), el('b', 'mq-nom', PERSOS[p].name));
  if (grande) d.append(el('span', 'mq-texte', PERSOS[p].text));
  return d;
}

/** Dos : couleur de la maison, masque noir, liseré or. */
export function dos(house: number): HTMLElement {
  const d = el('div', 'mq-carte mq-dos');
  d.style.background = HOUSES[house]!.color;
  d.append(svg('0 0 64 34', `<path d="M2 8 C14 2 26 6 32 12 C38 6 50 2 62 8 C62 22 52 32 40 28 C36 26 34 22 32 20 C30 22 28 26 24 28 C12 32 2 22 2 8 Z" fill="#14251F"/><ellipse cx="18" cy="16" rx="6" ry="4" fill="${HOUSES[house]!.color}"/><ellipse cx="46" cy="16" rx="6" ry="4" fill="${HOUSES[house]!.color}"/>`, 44, 24));
  return d;
}
