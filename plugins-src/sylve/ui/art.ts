// Pièces de Sylve, portées de la direction artistique (icônes de type, astres, cartes, dé, Éclat).
// Les SVG sont construits à partir de constantes uniquement (jamais de pseudo ni de texte venu du réseau).
import { FOYERS, GARDIENS, RECRUES, describe, type Aff, type Aura, type Foyer, type Gardien, type Recrue, type Type } from '../src/cards.ts';

const SVGNS = 'http://www.w3.org/2000/svg';
export const REC: Record<string, Recrue> = Object.fromEntries(RECRUES.map((c) => [c.id, c]));
export const GAR: Record<string, Gardien> = Object.fromEntries(GARDIENS.map((c) => [c.id, c]));
export const FOY: Record<string, Foyer> = Object.fromEntries(FOYERS.map((c) => [c.id, c]));

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

function svg(viewBox: string, inner: string, size: number): SVGSVGElement {
  const s = document.createElementNS(SVGNS, 'svg');
  s.setAttribute('viewBox', viewBox);
  s.setAttribute('width', String(size));
  s.setAttribute('height', String(size));
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = inner;
  return s;
}

/** Icône nommée (role=img) : l'information n'est jamais portée par la seule couleur. */
function named(label: string, s: SVGSVGElement, cls: string): HTMLElement {
  const d = el('span', cls);
  d.setAttribute('role', 'img');
  d.setAttribute('aria-label', label);
  d.append(s);
  return d;
}

export const TYPES: Record<Type, string> = { apprenti: 'Apprenti', apprentie: 'Apprentie', bete: 'Bête' };
const TETE = (c: string) => `<circle cx="20" cy="15" r="7" fill="none" stroke="${c}" stroke-width="3"/><path d="M8 36 C8 27 14 23 20 23 C26 23 32 27 32 36" fill="none" stroke="${c}" stroke-width="3"/>`;
const TYPE_SVG: Record<Type, (c: string) => string> = {
  apprenti: (c) => `${TETE(c)}<path d="M12 10 L20 4 L28 10" fill="none" stroke="${c}" stroke-width="3" stroke-linejoin="round"/>`,
  apprentie: (c) => `${TETE(c)}<path d="M27 12 C31 16 31 22 28 26" fill="none" stroke="${c}" stroke-width="3" stroke-linecap="round"/>`,
  bete: (c) => `<ellipse cx="20" cy="27" rx="8" ry="7" fill="none" stroke="${c}" stroke-width="3"/>${[[10, 15], [17, 9], [25, 9], [31, 15]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.5" fill="${c}"/>`).join('')}`,
};
export const typeIcon = (t: Type, size: number, color: string): HTMLElement => named(TYPES[t], svg('0 0 40 40', TYPE_SVG[t](color), size), 'sy-ico');

type AffKey = 'aube' | 'crepuscule' | 'aucune';
const key = (a: Aff): AffKey => a ?? 'aucune';
export const AFF: Record<AffKey, { label: string; bg: string; ink: string; astre: string }> = {
  aube: { label: 'de l’Aube', bg: '#F3D27A', ink: '#3A2E10', astre: '<circle cx="12" cy="12" r="5" fill="#B9801A"/><path d="M12 2V5M12 19V22M2 12H5M19 12H22M5 5L7 7M17 17L19 19M5 19L7 17M17 7L19 5" stroke="#B9801A" stroke-width="2" stroke-linecap="round"/>' },
  crepuscule: { label: 'du Crépuscule', bg: '#5E4CA8', ink: '#F1ECFF', astre: '<path d="M15 3 A9 9 0 1 0 21 15 A7 7 0 0 1 15 3 Z" fill="#E7E0FF"/>' },
  aucune: { label: 'sans affinité', bg: '#8C8470', ink: '#FAF6EA', astre: '<path d="M12 3 C7 9 7 15 12 21 C17 15 17 9 12 3 Z" fill="none" stroke="#FAF6EA" stroke-width="2"/>' },
};
export const astre = (a: Aff, size: number): HTMLElement => named(AFF[key(a)].label, svg('0 0 24 24', AFF[key(a)].astre, size), 'sy-ico');

const ECLAT = '<path d="M20 3 L33 14 L27 36 H13 L7 14 Z" fill="#F2B84B" stroke="#9A6A14" stroke-width="2" stroke-linejoin="round"/><path d="M20 3 L20 36 M7 14 H33" stroke="#FFE3A3" stroke-width="1.5"/>';
export const eclat = (size: number): SVGSVGElement => svg('0 0 40 40', ECLAT, size);
const FLAMME = '<path d="M30 8 C22 20 20 28 24 36 C26 30 30 28 30 28 C30 28 34 30 36 36 C40 28 38 20 30 8 Z" fill="#F2B84B"/><path d="M8 48 H52 M14 42 L46 50 M46 42 L14 50" stroke="#C98A3A" stroke-width="3" stroke-linecap="round"/>';
const FEUILLE = '<path d="M35 4 C20 18 14 30 14 40 C14 52 24 60 35 60 C46 60 56 52 56 40 C56 30 50 18 35 4 Z" fill="none" stroke="#F2B84B" stroke-width="3"/><path d="M35 22 V54 M35 34 L26 28 M35 42 L44 36" stroke="#CFE0B8" stroke-width="3" stroke-linecap="round"/>';
export const feuille = (size: number): SVGSVGElement => svg('0 0 70 64', FEUILLE, size);

export const AURAS: Record<Aura, string> = {
  sourceClaire: 'les autres ne peuvent ni te voler ni te faire défausser',
  saule: 'les autres doivent sacrifier 4 recrues au lieu de 3 pour éveiller',
  tortue: 'tu éveilles un Gardien en sacrifiant 2 recrues au lieu de 3',
  lanterne: 'recruter te coûte 2 Éclats au lieu de 3',
  roiCorbeaux: 'quand un autre joueur recrute, tu gagnes 1 Éclat',
  pierreLevee: 'à chaque lancer de 7, de n’importe quel joueur, tu gagnes 1 Éclat',
  tisserande: 'au début de ton tour, tu gagnes 1 Éclat',
  abeilles: 'chaque fois que ton Foyer s’éveille, +1 de plus',
  loupAlpha: 'quand tu voles des Éclats, tu en voles 1 de plus',
  gel: 'les Foyers des autres rapportent 1 Éclat de moins',
};
const phrase = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1) + '.';
/** Texte d'une carte (recrue, Gardien, Foyer). */
export function texte(id: string): string {
  const g = GAR[id];
  if (g?.aura) return phrase(AURAS[g.aura]);
  return ((REC[id] ?? g ?? FOY[id])?.effects ?? []).map((e) => phrase(describe(e))).join(' ');
}
/** Numéros auxquels une carte s'éveille ([] pour un Gardien passif). */
export const numeros = (id: string): number[] => FOY[id]?.ns ?? (REC[id] ? [REC[id].n] : GAR[id]?.n ? [GAR[id].n] : []);
export const nom = (id: string): string => (REC[id] ?? GAR[id] ?? FOY[id])?.name ?? id;
/** Description complète pour les lecteurs d'écran ; le nom vient en premier. */
export function label(id: string): string {
  const r = REC[id];
  if (r) return `${r.name}, ${TYPES[r.type]} ${AFF[key(r.aff)].label}, ${r.n} : ${texte(id)}`;
  const g = GAR[id];
  if (g) return `${g.name}, Gardien ${g.n ? `actif, ${g.n}` : 'passif'} : ${texte(id)}`;
  const f = FOY[id];
  return f ? `${f.name}, Foyer, ${f.ns.join(' et ')} : ${texte(id)}` : id;
}

/** Carte de recrue de la clairière : bandeau d'affinité (numéro, astre, type), nom, effet. */
export function recrue(id: string): HTMLElement {
  const r = REC[id]!;
  const a = AFF[key(r.aff)];
  const d = el('span', 'sy-carte');
  const band = el('span', 'sy-band');
  band.style.cssText = `background:${a.bg};color:${a.ink}`;
  band.append(el('b', 'sy-num', String(r.n)), astre(r.aff, 16), typeIcon(r.type, 22, a.ink));
  d.append(band, el('b', 'sy-nom', r.name), el('span', 'sy-texte', texte(id)));
  return d;
}

/** Petite carte du bosquet (recrue, Foyer ou Gardien actif). */
export function mini(id: string): HTMLElement {
  const d = el('div', 'sy-mini');
  d.setAttribute('role', 'img');
  d.setAttribute('aria-label', label(id));
  d.title = label(id);
  const r = REC[id];
  if (r) {
    const a = AFF[key(r.aff)];
    const band = el('span', 'sy-mband');
    band.style.cssText = `background:${a.bg};color:${a.ink}`;
    band.append(astre(r.aff, 11), typeIcon(r.type, 12, a.ink));
    d.append(band, el('span', 'sy-mnom', r.name));
  } else {
    d.classList.add(FOY[id] ? 'sy-mini--foyer' : 'sy-mini--gardien');
    d.append(svg(FOY[id] ? '0 0 60 56' : '0 0 70 64', FOY[id] ? FLAMME : FEUILLE, 18), el('span', 'sy-mnom', nom(id)));
  }
  return d;
}

/** Dé : faces à points (3×3). */
const PIPS: Record<number, number[]> = { 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
export function de(n: number): HTMLElement {
  const d = el('div', 'sy-de');
  d.setAttribute('role', 'img');
  d.setAttribute('aria-label', `Dé : ${n}`);
  for (let i = 0; i < 9; i++) d.append(el('span', PIPS[n]?.includes(i) ? 'sy-pip' : ''));
  return d;
}
