// Pièces de Caravane, portées des composants « Carte », « Contrat », « Sceau » et de la lanterne du canevas de direction artistique.
// Les SVG sont construits à partir de constantes et de nombres uniquement (jamais de pseudo ni de texte venu du réseau).
import { cardName, suitName, type Card, type Contract, type LanternPos, type Seat, type Suit } from '../src/core.ts';
import type { Token } from '../src/missions.ts';

const SVGNS = 'http://www.w3.org/2000/svg';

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

// --- voyageurs : une forme ET une couleur, hors des teintes des marchandises ---------------------
export interface SeatStyle { shape: string; color: string; bg: string }
export const SEATS: SeatStyle[] = [
  { shape: '▲', color: '#F28C6B', bg: 'rgba(242,140,107,.16)' },
  { shape: '●', color: '#4FC1C1', bg: 'rgba(79,193,193,.16)' },
  { shape: '■', color: '#B7A2EB', bg: 'rgba(183,162,235,.16)' },
  { shape: '◆', color: '#E8D35A', bg: 'rgba(232,211,90,.14)' },
  { shape: '★', color: '#EE8FB8', bg: 'rgba(238,143,184,.16)' },
];

// --- cartes ----------------------------------------------------------------------------------------
const T: Record<Suit, { teinte: string; encre: string; nom: string }> = {
  safran: { teinte: '#C9541F', encre: '#8E3410', nom: 'SAFRAN' },
  indigo: { teinte: '#2F3C8C', encre: '#25306F', nom: 'INDIGO' },
  the: { teinte: '#55752C', encre: '#3C5620', nom: 'THÉ' },
  sel: { teinte: '#5F7286', encre: '#44546A', nom: 'SEL' },
  etoile: { teinte: '#F4C969', encre: '#F4C969', nom: 'ÉTOILE' },
};
const SYMBOLE: Record<Suit, string> = {
  safran: '<g fill="#C9541F"><path d="M17 4 C21 10 21 15 17 19 C13 15 13 10 17 4Z"/><path d="M5 13 C12 12 15 15 16 20 C10 21 6 18 5 13Z"/><path d="M29 13 C22 12 19 15 18 20 C24 21 28 18 29 13Z"/><rect x="16" y="19" width="2" height="11" rx="1"/></g>',
  indigo: '<path d="M17 3 C22 11 27 16 27 22 A10 10 0 0 1 7 22 C7 16 12 11 17 3Z" fill="#2F3C8C"/>',
  the: '<path d="M17 3 C27 9 28 21 17 31 C6 21 7 9 17 3Z" fill="#55752C"/><path d="M17 8 V28" stroke="#F3E4C2" stroke-width="1.6"/>',
  sel: '<path d="M17 3 L28 12 L24 29 H10 L6 12Z" fill="#5F7286"/><path d="M6 12 H28 M17 3 L14 12 L17 29 L20 12Z" stroke="#F3E4C2" stroke-width="1.1" fill="none" stroke-opacity=".7"/>',
  etoile: '<path d="M17 2 l4.2 10.2 11 .9 -8.4 7.2 2.6 10.7 -9.4 -5.8 -9.4 5.8 2.6 -10.7 -8.4 -7.2 11 -.9z" fill="#F4C969"/>',
};
const DOS = `<rect x="6" y="6" width="108" height="156" rx="7" fill="none" stroke="#F4B04A" stroke-opacity=".55"/>
<g fill="#F4C969" opacity=".8"><circle cx="24" cy="26" r="1.2"/><circle cx="92" cy="20" r="1"/><circle cx="74" cy="40" r="1.4"/><circle cx="36" cy="52" r=".9"/><circle cx="98" cy="58" r="1"/></g>
<path d="M60 44 l4 10 10 1 -8 7 3 10 -9 -6 -9 6 3 -10 -8 -7 10 -1z" fill="#F4C969"/>
<path d="M6 120 C30 104 46 116 66 106 C84 98 98 108 114 102 V162 H6 Z" fill="#3A2C66"/>
<path d="M6 136 C28 126 52 138 74 128 C92 120 104 130 114 126 V162 H6 Z" fill="#2A2150"/>
<text x="60" y="152" text-anchor="middle" font-family="Rozha One, serif" font-size="13" fill="#F4C969" letter-spacing="2">CARAVANE</text>`;

/** Symbole de la marchandise (pistil, goutte, feuille, cristal, étoile) : jamais la couleur seule. */
export function symbole(s: Suit, taille: number): SVGSVGElement {
  const e = svg('0 0 34 34', SYMBOLE[s], { width: String(taille), height: String(taille) });
  e.dataset.symbole = s;
  return e;
}

/** Carte de 120×168 mise à l'échelle `largeur` ; null = dos. */
export function carte(c: Card | null, largeur: number, opts: { lueur?: boolean } = {}): HTMLElement {
  const box = el('div', 'cv-carte');
  box.style.cssText = `width:${largeur}px;height:${Math.round(largeur * 1.4)}px`;
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', c ? cardName(c) : 'Carte face cachée');
  const nuit = !c || c.s === 'etoile';
  const f = el('div', `cv-carte-f${nuit ? ' is-nuit' : ''}${c?.s === 'etoile' ? ' is-etoile' : ''}${opts.lueur ? ' is-lueur' : ''}`);
  f.style.transform = `scale(${largeur / 120})`;
  if (!c) f.append(svg('0 0 120 168', DOS, { width: '120', height: '168', class: 'cv-abs' }));
  else {
    const t = T[c.s];
    const v = String(c.v);
    const bande = el('div', 'cv-carte-bande');
    bande.style.background = t.teinte;
    const coin = el('div', 'cv-carte-coin', v);
    const coin2 = el('div', 'cv-carte-coin is-bas', v);
    const grand = el('div', 'cv-carte-grand', v);
    for (const x of [coin, coin2, grand]) x.style.color = t.encre;
    const sym = el('div', 'cv-carte-sym');
    sym.append(symbole(c.s, 34));
    const nom = el('div', 'cv-carte-nom', t.nom);
    nom.style.color = t.encre;
    f.append(bande, coin, coin2, grand, sym, nom);
  }
  box.append(f);
  return box;
}

// --- sceaux ----------------------------------------------------------------------------------------
const genre = (t: Token): 'cire' | 'cuivre' | 'nuit' => (t === 'Ω' ? 'nuit' : t.startsWith('›') ? 'cuivre' : 'cire');
const CIRE = {
  cire: { cire: '#A3262A', bord: '#F3C2A8', encre: '#FFE7D6' },
  cuivre: { cire: '#B8743A', bord: '#FFE0B8', encre: '#2A1606' },
  nuit: { cire: '#241C4A', bord: '#F4C969', encre: '#F4C969' },
};
export const sceauLabel = (t: Token): string => {
  const g = genre(t);
  return g === 'nuit' ? 'Sceau de nuit : livré en dernier' : g === 'cuivre' ? `Sceau de cuivre ${t} : ordre relatif` : `Sceau de cire ${t} : ordre absolu`;
};

export function sceau(t: Token, taille: number): HTMLElement {
  const p = CIRE[genre(t)];
  const box = el('div', 'cv-sceau');
  box.style.cssText = `width:${taille}px;height:${taille}px`;
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', sceauLabel(t));
  box.append(svg('0 0 34 34', `<path d="M17 1.5 l3 2.2 3.6 -.6 1.6 3.3 3.4 1.4 -.4 3.6 2.4 2.8 -2 3 .9 3.5 -3.1 1.9 -.6 3.6 -3.6 .5 -2 3 -3.4 -1.2 -3.4 1.2 -2 -3 -3.6 -.5 -.6 -3.6 -3.1 -1.9 .9 -3.5 -2 -3 2.4 -2.8 -.4 -3.6 3.4 -1.4 1.6 -3.3 3.6 .6z" fill="${p.cire}"/>
<circle cx="17" cy="17" r="11" fill="none" stroke="${p.bord}" stroke-width="1.2" stroke-opacity=".75"/>`, { width: String(taille), height: String(taille), class: 'cv-abs' }));
  const base = t.length > 2 ? 12 : t.length > 1 ? 15 : 19;
  const txt = el('div', 'cv-sceau-t', t);
  txt.style.cssText = `font-size:${Math.round((base * taille) / 34)}px;color:${p.encre}`;
  box.append(txt);
  return box;
}

// --- contrats --------------------------------------------------------------------------------------
/** Bon de livraison 72×100 ; `nom` nomme le porteur dans le libellé ; `rompu` = tampon « ✕ PERDU ». */
export function contrat(k: Contract, nom: (s: Seat) => string, opts: { rompu?: boolean } = {}): HTMLElement {
  const t = T[k.card.s];
  const livre = k.doneAt !== null;
  const box = el('div', 'cv-contrat');
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', `Contrat ${cardName(k.card)}${k.token ? `, sceau ${k.token}` : ''}${k.owner ? `, pour ${nom(k.owner)}` : ''}${livre ? ', livré' : opts.rompu ? ', perdu' : ''}`);
  const papier = el('div', `cv-contrat-p${livre ? ' is-livre' : ''}`);
  const bande = el('div', 'cv-contrat-bande');
  bande.style.background = t.teinte;
  const v = el('div', 'cv-contrat-v', String(k.card.v));
  const n = el('div', 'cv-contrat-n', suitName(k.card.s));
  v.style.color = t.encre;
  n.style.color = t.encre;
  papier.append(bande, el('div', 'cv-contrat-k', 'CONTRAT'), v, n, el('div', 'cv-contrat-l'));
  box.append(papier);
  if (k.token) {
    const s = sceau(k.token, 30);
    s.classList.add('cv-contrat-sceau');
    box.append(s);
  }
  if (livre) box.append(el('div', 'cv-tampon', '✓ LIVRÉ'));
  else if (opts.rompu) box.append(el('div', 'cv-tampon is-rompu', '✕ PERDU'));
  return box;
}

// --- lanterne --------------------------------------------------------------------------------------
/** Lanterne : flamme en haut, au milieu ou en bas ; null = voilée (vent de sable) ; 'utilisee' = éteinte. */
export function lanterneSvg(pos: LanternPos | null | 'utilisee'): SVGElement {
  const y = pos === 'haut' ? 18 : pos === 'bas' ? 40 : 29;
  const [flamme, verre] = pos === 'utilisee' ? ['#3A3156', 'rgba(20,16,38,.6)'] : pos === null ? ['rgba(205,187,151,.35)', 'rgba(205,187,151,.12)'] : ['#F4B04A', 'rgba(244,176,74,.28)'];
  const label = pos === 'utilisee' ? 'Lanterne utilisée' : pos === null ? 'Lanterne voilée' : `Lanterne : ${pos === 'haut' ? 'sa plus forte' : pos === 'bas' ? 'sa plus faible' : 'sa seule'}`;
  return svg('0 0 40 64', `<path d="M20 2 V8" stroke="#8D7A55" stroke-width="2"/><path d="M12 8 H28 L31 14 H9 Z" fill="#8D7A55"/>
<rect x="9" y="14" width="22" height="38" rx="3" fill="${verre}" stroke="#8D7A55" stroke-width="2"/>
<rect x="13" y="${y}" width="14" height="8" rx="2" fill="${flamme}"/><path d="M9 52 H31 L28 58 H12 Z" fill="#8D7A55"/>`, { width: '40', height: '64', role: 'img', 'aria-label': label });
}

// --- feu de détresse et médaillon du chef ------------------------------------------------------------
export const feuSvg = (taille: number): SVGSVGElement => svg('0 0 54 64', '<path d="M27 4 C36 18 46 26 46 40 A19 19 0 0 1 8 40 C8 30 16 24 18 14 C22 22 26 22 27 4Z" fill="#E0663B"/><path d="M27 28 C32 34 36 38 36 45 A9 9 0 0 1 18 45 C18 39 23 36 27 28Z" fill="#F4C969"/>', { width: String(taille), height: String(Math.round((taille * 64) / 54)) });
export const chefSvg = (taille: number): SVGSVGElement => svg('0 0 54 54', '<circle cx="27" cy="27" r="24" fill="#2E2457" stroke="#F4C969" stroke-width="3"/><path d="M27 10 l4.5 10.5 11.4 1 -8.6 7.5 2.6 11.1 -9.9 -6 -9.9 6 2.6 -11.1 -8.6 -7.5 11.4 -1z" fill="#F4C969"/>', { width: String(taille), height: String(taille) });
