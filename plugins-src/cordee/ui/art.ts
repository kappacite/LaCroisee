// Cartes, icônes et identités de joueurs, portées des composants « Carte » et « Icône » du canevas de direction artistique.
// Les SVG sont construits à partir de constantes et de nombres uniquement (jamais de pseudo ni de texte venu du réseau).
import type { Card, Constraint, Mod } from '../src/core.ts';
import { constraintLabel } from '../src/core.ts';
import { modLabel } from '../src/scenarios.ts';

export const SVGNS = 'http://www.w3.org/2000/svg';

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

/** SVG à partir d'un balisage de confiance (constantes + nombres). */
export function svg(viewBox: string, inner: string, attrs: Record<string, string> = {}): SVGSVGElement {
  const s = document.createElementNS(SVGNS, 'svg');
  s.setAttribute('viewBox', viewBox);
  for (const [k, v] of Object.entries(attrs)) s.setAttribute(k, v);
  if (!('role' in attrs)) s.setAttribute('aria-hidden', 'true');
  s.innerHTML = inner;
  return s;
}

const n = (x: number): string => String(Number(x)); // force un nombre dans le balisage

// --- joueurs : une couleur ET une forme, toujours ---------------------------------------------
export interface Seat { shape: string; color: string; bg: string }
export const SEATS: Seat[] = [
  { shape: '▲', color: '#F0B865', bg: 'rgba(231,164,74,.16)' },
  { shape: '◆', color: '#8DD3E6', bg: 'rgba(111,195,217,.16)' },
  { shape: '■', color: '#DDA6D8', bg: 'rgba(201,139,196,.16)' },
  { shape: '▼', color: '#B2D795', bg: 'rgba(156,198,122,.16)' },
];

export const cardName = (c: Card): string => `${c.v} ${c.c === 'noir' ? '● noire' : '○ blanche'}`;
export const cardShort = (c: Card): string => `${c.v}${c.c === 'noir' ? '●' : '○'}`;

// --- grande carte (main, révélation) ----------------------------------------------------------
const DOS = `<rect x="0" y="0" width="100" height="140" fill="url(#cdDosCiel)"/>
<rect x="5" y="5" width="90" height="130" rx="5" fill="none" stroke="url(#cdDosOr)" stroke-width=".9"/>
<rect x="8" y="8" width="84" height="124" rx="3.5" fill="none" stroke="url(#cdDosOr)" stroke-width=".35" opacity=".7"/>
<path d="M20 112 V52 A30 30 0 0 1 80 52 V112 Z" fill="#162231" stroke="url(#cdDosOr)" stroke-width=".7"/>
<path d="M22 100 L36 78 L44 88 L56 62 L66 80 L72 72 L78 84 V110 H22 Z" fill="#2A3D52"/>
<path class="cd-vernis" d="M56 62 L52 70 L56 68 L60 72 Z M36 78 L33 83 L37 81 Z" fill="#F3EFE6" opacity=".9"/>
<path d="M22 106 L34 92 L46 100 L60 86 L78 98 V110 H22 Z" fill="#1F2E3F"/>
<path d="M22 100 L36 78 L44 88 L56 62 L66 80 L72 72 L78 84" fill="none" stroke="url(#cdDosOr)" stroke-width=".6"/>
<circle cx="50" cy="40" r="7" fill="none" stroke="url(#cdDosOr)" stroke-width=".7"/>
<path d="M50 28 V22 M50 58 V52 M38 40 H32 M68 40 H62" stroke="url(#cdDosOr)" stroke-width=".5"/>
<path d="M44 34 C56 28 58 50 48 46 C40 43 46 30 54 36" fill="none" stroke="url(#cdDosOr)" stroke-width=".8"/>
<text x="50" y="124" text-anchor="middle" font-family="Marcellus, serif" font-size="7" letter-spacing="2.4" fill="#E9C877">CORDÉE</text>
<path d="M14 14 l4 0 M14 14 l0 4 M86 14 l-4 0 M86 14 l0 4 M14 126 l4 0 M14 126 l0 -4 M86 126 l-4 0 M86 126 l0 -4" stroke="url(#cdDosOr)" stroke-width=".6"/>`;

/** Dégradés partagés du dos de carte : une seule définition par document. */
export function sharedDefs(): SVGSVGElement {
  return svg('0 0 1 1', `<defs>
<linearGradient id="cdDosCiel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#22334A"/><stop offset="1" stop-color="#121B27"/></linearGradient>
<linearGradient id="cdDosOr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9A7128"/><stop offset=".45" stop-color="#F3D58F"/><stop offset=".6" stop-color="#C9953E"/><stop offset="1" stop-color="#8A6420"/></linearGradient>
</defs>`, { class: 'cd-defs', width: '0', height: '0' });
}

/** Face d'une carte (sans le conteneur). */
function faceNodes(c: Card, w: number): HTMLElement[] {
  const noir = c.c === 'noir';
  const ink = noir ? '#E9C877' : '#1A1D22';
  const or = noir ? '#D9A84E' : '#A97A2C';
  const r = Math.max(3, Math.round(w * 0.07));
  const pad = Math.round(w * 0.075);
  const sym = noir ? '●' : '○';
  const cadre = el('div', 'cd-cadre');
  cadre.style.cssText = `inset:${Math.round(w * 0.04)}px;border-radius:${Math.round(r * 0.6)}px;border-color:${or}`;
  const corner = (pos: string): HTMLElement => {
    const d = el('div', 'cd-coin');
    d.style.cssText = `${pos};color:${ink}`;
    const i = el('span', 'cd-index', String(c.v));
    i.style.fontSize = `${Math.round(w * 0.15)}px`;
    const s = el('span', '', sym);
    s.style.cssText = `font-size:${Math.round(w * 0.085)}px;margin-top:${Math.round(w * 0.02)}px`;
    d.append(i, s);
    return d;
  };
  const mid = el('div', 'cd-mid');
  const emb = svg('0 0 40 22', `<path d="M2 21 L14 6 L19 12 L26 2 L38 21 Z" fill="none" stroke="${or}" stroke-width="1.2" stroke-linejoin="round"/><path d="M26 2 L23 7 L26 6 L29 8 Z M14 6 L12 9 L15 8 Z" fill="${or}"/>`);
  emb.style.cssText = `width:${Math.round(w * 0.3)}px;height:auto;margin-bottom:${Math.round(w * 0.02)}px`;
  const big = el('div', 'cd-gros', String(c.v));
  big.style.cssText = `font-size:${Math.round(w * 0.4)}px;color:${ink}`;
  const mot = el('div', 'cd-mot', `${sym} ${noir ? 'NOIR' : 'BLANC'}`);
  mot.style.cssText = `font-size:${Math.max(7, Math.round(w * 0.065))}px;margin-top:${Math.round(w * 0.04)}px;color:${or}`;
  mid.append(emb, big, mot);
  return [cadre, corner(`left:${pad}px;top:${pad}px`), corner(`right:${pad}px;bottom:${pad}px;transform:rotate(180deg)`), mid];
}

/** Dos sans numéro : le rang de pose reste dans les libellés (infobulle, lecteur d'écran). */
function backNodes(): Array<HTMLElement | SVGSVGElement> {
  return [svg('0 0 100 140', DOS, { width: '100%', height: '100%', class: 'cd-dos-art', preserveAspectRatio: 'none' })];
}

/** Carte du composant « Carte » : `null` = dos. */
export function bigCard(c: Card | null, w: number, opts: { rank?: number; sel?: boolean } = {}): HTMLElement {
  const h = Math.round(w * 1.4);
  const r = Math.max(3, Math.round(w * 0.07));
  const d = el('div', `cd-carte ${c === null ? 'cd-carte--dos' : c.c === 'noir' ? 'cd-carte--noir' : 'cd-carte--blanc'}`);
  d.style.cssText = `width:${w}px;height:${h}px;border-radius:${r}px;--lift:-${Math.round(w * 0.1)}px;--sh1:${Math.round(w * 0.04)}px;--sh2:${Math.round(w * 0.1)}px`;
  if (opts.sel) d.classList.add('is-sel');
  d.setAttribute('role', 'img');
  d.setAttribute('aria-label', c === null ? (opts.rank ? `Carte face cachée, posée en ${opts.rank}` : 'Dos de carte') : `Carte ${c.v} ${c.c === 'noir' ? 'noire' : 'blanche'}`);
  d.append(...(c === null ? backNodes() : faceNodes(c, w)), el('div', 'cd-reflet'));
  return d;
}

/** Carte retournable : dos d'un côté, face de l'autre (révélation). */
export function flipCard(c: Card, w: number, rank: number): HTMLElement {
  const box = el('div', 'cd-flip3d');
  box.style.cssText = `width:${w}px;height:${Math.round(w * 1.4)}px`;
  const inner = el('div', 'cd-flip3d-in');
  const back = bigCard(null, w, { rank });
  back.classList.add('cd-flip3d-dos');
  const face = bigCard(c, w);
  face.classList.add('cd-flip3d-face');
  inner.append(back, face);
  box.append(inner);
  return box;
}

// --- carte posée sur le plateau (50×70, dessin du composant Carte) -----------------------------
export const MC_W = 50;
/** Légère inclinaison, stable pour une carte donnée : la carte a l'air posée à la main. */
export const tilt = (rank: number): number => ((rank * 7) % 9) - 4;
export function miniCard(c: Card | null, seat: Seat | null, opts: { hint?: boolean; label?: string } = {}): HTMLElement {
  const d = el('div', 'cd-mc');
  const face = bigCard(c, MC_W);
  face.removeAttribute('role');
  face.removeAttribute('aria-label');
  face.setAttribute('aria-hidden', 'true');
  d.append(face);
  if (opts.hint) d.append(el('span', 'cd-mc-indice'));
  if (seat) {
    const pj = el('span', 'cd-pj', seat.shape);
    pj.style.color = seat.color;
    d.append(pj);
  }
  if (opts.label) {
    d.setAttribute('role', 'img');
    d.setAttribute('aria-label', opts.label);
  }
  return d;
}

// --- icônes de contraintes (composant « Icône ») ----------------------------------------------
type Coul = 'noir' | 'blanc' | 'mixte';
const N = { cf: '#1B1D21', cs: '#D9A84E', ci: '#E9C877', pip: '#E9C877' };
const B = { cf: '#F3EDE0', cs: '#B8893A', ci: '#1A1D22', pip: 'none' };
const DOSC = '<rect x="10" y="5" width="20" height="28" rx="3" fill="#22334A" stroke="#D9A84E" stroke-width="1.4"/><rect x="12.5" y="7.5" width="15" height="23" rx="1.5" fill="none" stroke="#D9A84E" stroke-width=".6" opacity=".6"/>';
const MIXTE = '<rect x="10" y="5" width="20" height="28" rx="3" fill="#F3EDE0"/><path d="M13 5h7v28h-7a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3z" fill="#1B1D21"/><rect x="10" y="5" width="20" height="28" rx="3" fill="none" stroke="#D9A84E" stroke-width="1.4"/>';
const plaque = (v: string): string => `<rect x="12" y="12.5" width="16" height="13" rx="3" fill="#10161D" stroke="#D9A84E" stroke-width=".8"/><text x="20" y="22.6" text-anchor="middle" font-family="Bodoni Moda, serif" font-weight="700" font-size="10.5" fill="#F0CC82">${v}</text>`;
const coloured = (coul: Coul, y = 18): string => {
  const c = coul === 'noir' ? N : B;
  return `<rect x="10" y="5" width="20" height="28" rx="3" fill="${c.cf}" stroke="${c.cs}" stroke-width="1.4"/><circle cx="20" cy="${y}" r="4.5" fill="${c.pip}" stroke="${c.ci}" stroke-width="1.4"/>`;
};
const SIGMA = '<text x="20" y="27" text-anchor="middle" font-family="Bodoni Moda, serif" font-weight="700" font-size="27" fill="#F0CC82">Σ</text>';
const dots = (pair: boolean): string => pair
  ? '<g fill="#F0CC82"><circle cx="16.5" cy="15" r="1.9"/><circle cx="23.5" cy="15" r="1.9"/><circle cx="16.5" cy="23" r="1.9"/><circle cx="23.5" cy="23" r="1.9"/></g>'
  : '<g fill="#F0CC82"><circle cx="16" cy="14.5" r="1.9"/><circle cx="20" cy="19" r="1.9"/><circle cx="24" cy="23.5" r="1.9"/></g>';

const ART: Record<string, (v: string, coul: Coul) => string> = {
  nb: () => `<g transform="rotate(-16 20 34)"><rect x="10" y="5" width="20" height="28" rx="3" fill="#22334A" stroke="#D9A84E" stroke-width="1.2"/></g><g transform="rotate(16 20 34)"><rect x="10" y="5" width="20" height="28" rx="3" fill="#22334A" stroke="#D9A84E" stroke-width="1.2"/></g>${DOSC}`,
  somme: () => `${SIGMA}<path d="M8 34.5 H32 M8 31.5 V37.5 M32 31.5 V37.5" stroke="#F0CC82" stroke-width="1.6" stroke-linecap="round"/>`,
  rang: (v) => `${DOSC}<text x="20" y="23.5" text-anchor="middle" font-family="Bodoni Moda, serif" font-weight="700" font-size="11" fill="#F3EFE6">#${v}</text>`,
  seule: (_v, coul) => {
    const o = coul === 'noir' ? B : N;
    return `<g transform="rotate(-14 20 34) translate(-5 0)" opacity=".5"><rect x="10" y="5" width="20" height="28" rx="3" fill="${o.cf}" stroke="${o.cs}" stroke-width="1.2"/></g><path d="M4 8 L18 30" stroke="#D0613F" stroke-width="2.4" stroke-linecap="round"/><g transform="translate(4 1)">${coloured(coul, 19)}</g>`;
  },
  cmax: (_v, coul) => {
    const c = coul === 'noir' ? N : B;
    return `<g transform="rotate(-16 20 34)"><rect x="10" y="5" width="20" height="28" rx="3" fill="${c.cf}" stroke="${c.cs}" stroke-width="1.2"/></g>${coloured(coul, 17)}`;
  },
  pair2: (_v, coul) => `<g transform="translate(-5 1) rotate(-8 20 20)">${coloured('noir')}</g><g transform="translate(5 -1) rotate(8 20 20)">${coloured(coul === 'mixte' ? 'blanc' : coul)}</g>`,
  parite: (v) => `<rect x="12" y="10.5" width="16" height="17" rx="3" fill="#10161D" stroke="#D9A84E" stroke-width=".8"/>${dots(v !== 'impair')}`,
  sommeParite: (v) => `<text x="20" y="24" text-anchor="middle" font-family="Bodoni Moda, serif" font-weight="700" font-size="24" fill="#F0CC82">Σ</text><g fill="#F0CC82">${v === 'impair' ? '<circle cx="13" cy="35" r="1.9"/><circle cx="20" cy="35" r="1.9"/><circle cx="27" cy="35" r="1.9"/>' : '<circle cx="15" cy="35" r="1.9"/><circle cx="25" cy="35" r="1.9"/>'}</g>`,
  max: (v) => MIXTE + plaque(v),
  min: (v) => MIXTE + plaque(v),
  valeur: (v) => MIXTE + plaque(v),
  double: () => {
    const one = (t: string, sw: string) => `<g transform="${t}"><rect x="10" y="5" width="20" height="28" rx="3" fill="#F3EDE0"/><path d="M13 5h7v28h-7a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3z" fill="#1B1D21"/><rect x="10" y="5" width="20" height="28" rx="3" fill="none" stroke="#D9A84E" stroke-width="${sw}"/><rect x="13" y="14" width="14" height="11" rx="2.5" fill="#10161D"/><text x="20" y="22.6" text-anchor="middle" font-family="Bodoni Moda, serif" font-weight="700" font-size="9.5" fill="#F0CC82">x</text></g>`;
    return one('translate(-5 2) rotate(-8 20 20)', '1.2') + one('translate(5 -1) rotate(8 20 20)', '1.4');
  },
  chaque: () => '<g fill="#F0B865"><circle cx="9" cy="15" r="3.8"/><path d="M3 33 C3 25 5.5 21 9 21 C12.5 21 15 25 15 33 Z"/></g><g fill="#8DD3E6"><circle cx="20" cy="11" r="3.8"/><path d="M14 29 C14 21 16.5 17 20 17 C23.5 17 26 21 26 29 Z"/></g><g fill="#DDA6D8"><circle cx="31" cy="15" r="3.8"/><path d="M25 33 C25 25 27.5 21 31 21 C34.5 21 37 25 37 33 Z"/></g>',
  un: () => '<g fill="none" stroke="#5A6672" stroke-width="1.2" stroke-dasharray="2 2"><circle cx="8" cy="16" r="3.4"/><path d="M3 32 C3 25 5 22 8 22 C11 22 13 25 13 32 Z"/></g><g fill="#E8D9B0"><circle cx="21" cy="11" r="5"/><path d="M12 34 C12 24 15.5 19 21 19 C26.5 19 30 24 30 34 Z"/></g>',
  meme: () => `${SIGMA}<path d="M10 4 L4 8 L10 12 M4 8 H16" fill="none" stroke="#8DD3E6" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  proche: () => '<circle cx="20" cy="20" r="17" fill="none" stroke="#D9A84E" stroke-width="1.2" opacity=".55"/><circle cx="20" cy="20" r="12" fill="none" stroke="#D9A84E" stroke-width="1.2" opacity=".8"/><text x="20" y="26" text-anchor="middle" font-family="Bodoni Moda, serif" font-weight="700" font-size="17" fill="#F0CC82">Σ</text>',
  haute: (_v, coul) => (coul === 'mixte' ? MIXTE : coloured(coul)),
  basse: (_v, coul) => (coul === 'mixte' ? MIXTE : coloured(coul)),
  montee: () => '<g fill="#D9A84E"><rect x="5" y="26" width="7" height="9" rx="1"/><rect x="16.5" y="18" width="7" height="17" rx="1"/><rect x="28" y="9" width="7" height="26" rx="1"/></g><path d="M6 20 L18 12 L28 4 M22 4 H28 V10" fill="none" stroke="#F3EFE6" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
};
const M = (d: string): string => `<g fill="none" stroke="#8DD3E6" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</g>`;
const MODS: Record<Mod['k'], string> = {
  descente: M('<path d="M4 8 L14 14 L20 12 L36 30"/><path d="M28 31 H36 V23"/>'),
  arete: M('<path d="M3 30 L12 16 L17 22 L25 8 L37 30"/>'),
  silence: M('<path d="M20 6 L30 18 L20 30 L10 18 Z"/><path d="M7 33 L33 5" stroke="#D0613F"/>'),
  vent: M('<path d="M5 13 H22 a4 4 0 1 0 -4 -4"/><path d="M5 20 H30 a4 4 0 1 1 -4 4"/><path d="M5 27 H16"/>'),
  rocher: M('<path d="M4 33 L8 22 L16 17 L25 19 L31 27 L33 33 Z" fill="#57554F" stroke="#8E8A82"/><rect x="21" y="4" width="12" height="16" rx="2" fill="#F3EDE0" stroke="#D9A84E" stroke-width="1.2"/><text x="27" y="15.5" text-anchor="middle" font-family="Bodoni Moda, serif" font-weight="700" font-size="8" fill="#1A1D22" stroke="none">7</text>'),
  brouillard: M('<path d="M4 12 q4 -4 8 0 t8 0 t8 0 t8 0"/><path d="M4 20 q4 -4 8 0 t8 0 t8 0 t8 0" opacity=".75"/><path d="M4 28 q4 -4 8 0 t8 0 t8 0 t8 0" opacity=".5"/>'),
  eboulement: M('<path d="M6 6 L14 4 L16 11 L9 13 Z"/><path d="M19 13 L25 12 L26 18 L20 19 Z"/><path d="M11 21 L16 20 L17 25 L12 26 Z"/><path d="M3 35 H24" opacity=".6"/>'),
  bivouac: M('<path d="M3 33 L18 7 L33 33 Z"/><path d="M18 7 V33 M14 33 L18 24 L22 33"/><path d="M34 33 c-3 -3 -1 -7 1 -9 c1 3 4 4 2 9 z" fill="#F0A050" stroke="#F0A050" stroke-width="1"/>'),
};
const MOD_BADGE: Partial<Record<Mod['k'], string>> = { arete: '≠', eboulement: '5' };

function iconBox(inner: string, badge: string, size: number, label: string): HTMLElement {
  const d = el('span', 'cd-ico');
  d.style.width = d.style.height = `${size}px`;
  d.setAttribute('role', 'img');
  d.setAttribute('aria-label', label);
  d.title = label;
  const b = badge
    ? `<circle cx="32" cy="32" r="8.5" fill="#D9A84E" stroke="#10161D" stroke-width="1.6"/><text x="32" y="${badge.length > 1 ? 35 : 36.2}" text-anchor="middle" font-family="Manrope, sans-serif" font-weight="800" font-size="${badge.length > 1 ? 8.5 : 12}" fill="#10161D">${badge}</text>`
    : '';
  d.append(svg('0 0 40 40', inner + b, { width: '100%', height: '100%' }));
  return d;
}

export interface ConstraintArt { code: string; v: string; coul: Coul; badge: string; text: string }

export function constraintArt(c: Constraint): ConstraintArt {
  const a = (code: string, o: Partial<ConstraintArt> = {}): ConstraintArt => ({ code, v: '', coul: 'mixte', badge: '', text: '', ...o });
  switch (c.k) {
    case 'count': return a('nb', { badge: n(c.n) });
    case 'countMin': return a('nb', { badge: `≥${n(c.n)}` });
    case 'countMax': return a('nb', { badge: `≤${n(c.n)}` });
    case 'sum': return a('somme', { text: `${n(c.min)}–${n(c.max)}` });
    case 'order': return a('rang', { v: n(c.rank) });
    case 'color': return a('seule', { coul: c.color });
    case 'hasColor': return a('cmax', { coul: c.color, badge: '≥1' });
    case 'colorMax': return a('cmax', { coul: c.color, badge: `≤${n(c.n)}` });
    case 'colorEven': return a('pair2', { badge: '=' });
    case 'parity': return a('parite', { v: c.parity === 'odd' ? 'impair' : 'pair' });
    case 'sumParity': return a('sommeParite', { v: c.parity === 'odd' ? 'impair' : 'pair' });
    case 'maxValue': return a('max', { v: n(c.v), badge: '≤' });
    case 'minValue': return a('min', { v: n(c.v), badge: '≥' });
    case 'contains': return a('valeur', { v: n(c.v) });
    case 'sameCount': return a('nb', { badge: '=', text: `P${n(c.palier + 1)}` });
    case 'closest': return a('proche', { text: n(c.v) });
    case 'double': return a('double', { badge: '=' });
    case 'everyPlayer': return a('chaque');
    case 'onePlayer': return a('un', { badge: '1' });
    case 'samePrev': return a('meme', { badge: '=' });
    case 'holdsMax': return a('haute', { badge: '+' });
    case 'holdsMin': return a('basse', { badge: '−' });
  }
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export function constraintIcon(c: Constraint, size: number): HTMLElement {
  const a = constraintArt(c);
  return iconBox((ART[a.code] as (v: string, coul: Coul) => string)(a.v, a.coul), a.badge, size, capital(constraintLabel(c)));
}

export function modIcon(m: Mod | { k: 'montee' }, size: number): HTMLElement {
  if (m.k === 'montee') return iconBox((ART.montee as () => string)(), '', size, 'Les sommes montent de P1 à P6');
  return iconBox(MODS[m.k], MOD_BADGE[m.k] ?? '', size, modLabel(m));
}

export function fogIcon(size: number): HTMLElement {
  return iconBox(MODS.brouillard, '', size, 'Contrainte cachée par le brouillard jusqu’à la 6e carte');
}

/** Nom court et description d'un modificateur (panneaux et pastilles). */
export const MOD_NAME: Record<Mod['k'], string> = {
  descente: 'Descente', arete: 'Arête', silence: 'Silence', vent: 'Vent', rocher: 'Rocher',
  brouillard: 'Brouillard', eboulement: 'Éboulement', bivouac: 'Bivouac',
};
export const MOD_SHORT: Record<Mod['k'], string> = {
  descente: 'les sommes descendent de P1 au sommet', arete: "pas d'égalité entre paliers voisins", silence: 'aucun indice',
  vent: 'on joue dans le sens antihoraire', rocher: 'une carte posée face visible au départ',
  brouillard: "une contrainte cachée jusqu'à la 6e carte", eboulement: '5 paliers seulement', bivouac: 'chacun montre une carte avant de jouer',
};
