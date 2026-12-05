// Pièces de Zénith, portées du canevas de direction artistique (ballons, dés, cartes).
// Les SVG sont construits à partir de constantes et de nombres uniquement (jamais de pseudo ni de texte venu du réseau).
import { CARDS, type Face, type Kind } from '../src/core.ts';

const SVGNS = 'http://www.w3.org/2000/svg';

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

/** SVG à partir d'un balisage de confiance (constantes + nombres). */
function svg(viewBox: string, inner: string, w: number, h: number): SVGSVGElement {
  const s = document.createElementNS(SVGNS, 'svg');
  s.setAttribute('viewBox', viewBox);
  s.setAttribute('width', String(w));
  s.setAttribute('height', String(h));
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = inner;
  return s;
}

// --- ballons : une couleur ET un motif -----------------------------------------------------------
const W = '#FFF8EE';
export const BALLONS: { nom: string; fill: string; motif: string }[] = [
  { nom: 'Coquelicot', fill: '#E4573D', motif: `<path d="M22 2 V44" stroke="${W}" stroke-width="3"/>` },
  { nom: 'Lagon', fill: '#1F9AA8', motif: `<path d="M4 18 H40 M4 28 H40" stroke="${W}" stroke-width="3"/>` },
  { nom: 'Prune', fill: '#8B5BB5', motif: `<circle cx="15" cy="18" r="3.5" fill="${W}"/><circle cx="29" cy="18" r="3.5" fill="${W}"/><circle cx="22" cy="29" r="3.5" fill="${W}"/>` },
  { nom: 'Moutarde', fill: '#E0A526', motif: `<path d="M8 10 L36 36 M36 10 L8 36" stroke="${W}" stroke-width="3"/>` },
  { nom: 'Pomme', fill: '#5FA34A', motif: `<path d="M12 4 V40 M32 4 V40" stroke="${W}" stroke-width="3"/>` },
  { nom: 'Rose', fill: '#E26FA0', motif: `<path d="M4 24 C12 16 18 32 22 24 C26 16 32 32 40 24" stroke="${W}" stroke-width="3" fill="none"/>` },
];

/** Ballon du siège `seatIndex` ; `taille` = hauteur en px. */
export function ballon(seatIndex: number, taille: number): SVGElement {
  const b = BALLONS[((seatIndex % BALLONS.length) + BALLONS.length) % BALLONS.length]!;
  const s = svg('0 0 44 56', `<path d="M22 2 C8 2 2 12 2 22 C2 33 14 40 18 44 H26 C30 40 42 33 42 22 C42 12 36 2 22 2 Z" fill="${b.fill}"/>${b.motif}<rect x="16" y="47" width="12" height="8" rx="2" fill="#8A5A36"/>`, Math.round((taille * 44) / 56), taille);
  s.removeAttribute('aria-hidden');
  s.setAttribute('role', 'img');
  s.setAttribute('aria-label', `Ballon ${b.nom}`);
  return s;
}

// --- dés : une forme ET une couleur --------------------------------------------------------------
export const FACE_NAMES: Record<Face, string> = { soleil: 'Soleil', courrier: 'Courrier', corde: 'Corde', nuage: 'Nuage' };
const DES: Record<Face, { bg: string; bord: string; glyph: string }> = {
  soleil: { bg: W, bord: '#D9C7AE', glyph: '<circle cx="20" cy="20" r="8" fill="#F2A33A"/><g stroke="#F2A33A" stroke-width="3" stroke-linecap="round"><path d="M20 3V8M20 32V37M3 20H8M32 20H37M8 8L11.5 11.5M28.5 28.5L32 32M8 32L11.5 28.5M28.5 11.5L32 8"/></g>' },
  courrier: { bg: '#EEF5FB', bord: '#9FC3E0', glyph: '<rect x="6" y="10" width="28" height="20" rx="3" fill="none" stroke="#1F6FA8" stroke-width="3"/><path d="M7 12 L20 22 L33 12" fill="none" stroke="#1F6FA8" stroke-width="3" stroke-linejoin="round"/>' },
  corde: { bg: '#FFF1EC', bord: '#C2452D', glyph: '<path d="M6 26 C14 26 14 14 22 14 H32" fill="none" stroke="#C2452D" stroke-width="3.5" stroke-linecap="round"/><path d="M27 8 L34 14 L27 20" fill="none" stroke="#C2452D" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>' },
  nuage: { bg: W, bord: '#D9C7AE', glyph: '<path d="M12 27 H29 A6 6 0 0 0 28 15 A8 8 0 0 0 13 17 A5 5 0 0 0 12 27 Z" fill="none" stroke="#B4BFCF" stroke-width="2.5"/>' },
};

/** Dé de face `f` ; `taille` = côté en px. */
export function de(f: Face, taille: number): HTMLElement {
  const d = DES[f];
  const e = el('div', `zn-de zn-de--${f}`);
  e.style.cssText = `width:${taille}px;height:${taille}px;background:${d.bg};border-color:${d.bord};box-shadow:0 4px 0 ${d.bord}`;
  e.setAttribute('role', 'img');
  e.setAttribute('aria-label', FACE_NAMES[f]);
  const g = Math.round(taille * 0.6);
  e.append(svg('0 0 40 40', d.glyph, g, g));
  return e;
}

// --- cartes ----------------------------------------------------------------------------------------
export const COUT_COULEUR = ['#2E8A6B', '#1F6FA8', '#C27A12', '#C2452D'] as const;

/** Carte de vol (`null` = dos) ; `largeur` en px, rapport 128×182 des maquettes. */
export function carte(k: Kind | null, largeur: number): HTMLElement {
  const e = el('div', 'zn-carte');
  e.style.setProperty('--k', String(largeur / 128));
  e.style.width = `${largeur}px`;
  e.style.height = `${Math.round((largeur * 182) / 128)}px`;
  if (k === null) {
    e.classList.add('zn-carte--dos');
    e.setAttribute('role', 'img');
    e.setAttribute('aria-label', 'Carte face cachée');
    e.append(svg('0 0 40 40', DES.soleil.glyph.replace(/#F2A33A/g, '#FFE6CC'), Math.round(largeur * 0.4), Math.round(largeur * 0.4)));
    return e;
  }
  const c = CARDS[k];
  const bandeau = el('div', 'zn-carte-cout', String(c.cost));
  bandeau.style.background = COUT_COULEUR[c.cost];
  e.setAttribute('aria-label', `${c.name}, ${c.cost} Soleil${c.cost > 1 ? 's' : ''} : ${c.text}`);
  e.append(bandeau, el('div', 'zn-carte-vide'), el('div', 'zn-carte-nom', c.name), el('div', 'zn-carte-texte', c.text));
  return e;
}
