// Plateau : la montagne vue du dessus, paliers en anneau autour du sommet (composant « Plateau » du canevas).
import type { Constraint } from '../src/core.ts';
import { constraintLabel } from '../src/core.ts';
import type { PublicPlaced } from '../src/rules.ts';
import { MC_W, SVGNS, constraintArt, constraintIcon, el, fogIcon, miniCard, svg, tilt, type Seat } from './art.ts';
import { DEFS, TERRAIN, TOP } from './relief.ts';

export const PALIER_NAMES = (n: number): string[] =>
  n === 5 ? ['Camp de base', 'Alpage', 'Éboulis', 'Roche', 'Neige'] : ['Camp de base', 'Alpage', 'Éboulis', 'Roche', 'Glacier', 'Neige'];

const FILLS: Array<[string, string]> = [['#3E7A4E', '.38'], ['#8FA65A', '.3'], ['#9C8E72', '.32'], ['#7B7C83', '.36'], ['#8CC6DE', '.3'], ['#FFFFFF', '.3']];
const CX = 270; // centre dans le repère du SVG (viewBox -70 0 680 540)
const R_IN = 112;
const R_OUT = 258;

const rad = (d: number): number => (d * Math.PI) / 180;
const f = (x: number): string => x.toFixed(1);
const at = (r: number, deg: number): [number, number] => [CX + r * Math.cos(rad(deg)), CX + r * Math.sin(rad(deg))];
const span = (n: number): number => 360 / n;
/** Milieu angulaire du palier i : P1 en bas, puis sens horaire. */
export const midAngle = (i: number, n: number): number => 90 + (i + 0.5) * span(n);

function sectorPath(i: number, n: number): string {
  const a1 = 90 + i * span(n) + 2;
  const a2 = 90 + (i + 1) * span(n) - 2;
  const [x1, y1] = at(R_OUT, a1);
  const [x2, y2] = at(R_OUT, a2);
  const [x3, y3] = at(R_IN, a2);
  const [x4, y4] = at(R_IN, a1);
  return `M${f(x1)} ${f(y1)}A${R_OUT} ${R_OUT} 0 0 1 ${f(x2)} ${f(y2)}L${f(x3)} ${f(y3)}A${R_IN} ${R_IN} 0 0 0 ${f(x4)} ${f(y4)}Z`;
}

/** Position dans le cadre HTML 680×540 (le SVG est décalé de 70 px). */
const pos = (r: number, deg: number): [number, number] => {
  const [x, y] = at(r, deg);
  return [x + 70, y];
};
const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

export interface BoardOpts {
  board: PublicPlaced[][];
  constraints: (Constraint[] | null)[];
  mode: 'pose' | 'vide' | 'revelation';
  seatOf: (id: string) => Seat | null;
  nameOf: (id: string) => string;
  target?: number | null;
  slot?: boolean; // emplacement « + » sur le palier visé
  onPick?: ((p: number) => void) | null;
  air?: string | null; // carte en cours de retournement (clé palier:rang) : emplacement lumineux
  verdicts?: (boolean | null)[]; // ✓ / ✗ par palier
}

export const cardKey = (p: number, x: PublicPlaced): string => `${p}:${x.rank}`;

export function boardEl(o: BoardOpts): HTMLElement {
  const n = o.board.length;
  const root = el('div', `cd-plateau cd-plateau--${o.mode}`);
  const names = PALIER_NAMES(n);

  let sectors = '<g stroke="#F3EFE6" stroke-opacity=".4" stroke-width="1">';
  for (let i = 0; i < n; i++) {
    const [c, a] = FILLS[i + (n === 5 && i === 4 ? 1 : 0)] as [string, string];
    sectors += `<path d="${sectorPath(i, n)}" fill="${c}" fill-opacity="${a}"/>`;
  }
  sectors += '</g>';
  // Frontières : une tranchée sombre entre deux paliers ; la jointure P6 | P1 est la corde rouge.
  let seps = '';
  for (let k = 1; k < n; k++) {
    const [x1, y1] = at(R_IN - 4, 90 + k * span(n));
    const [x2, y2] = at(R_OUT + 4, 90 + k * span(n));
    seps += `M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}`;
  }
  const [sx1, sy1] = at(R_IN - 4, 90);
  const [sx2, sy2] = at(R_OUT + 6, 90);
  const seam = `M${f(sx1)} ${f(sy1)}L${f(sx2)} ${f(sy2)}`;
  sectors += `<g aria-hidden="true" stroke-linecap="round"><path d="${seps}" stroke="#0A0E13" stroke-opacity=".82" stroke-width="6"/><path d="${seps}" stroke="#F3EFE6" stroke-opacity=".28" stroke-width="1"/>`
    + `<path d="${seam}" stroke="#0A0E13" stroke-opacity=".85" stroke-width="10"/><path d="${seam}" stroke="#D0613F" stroke-width="3.5"/><path d="${seam}" stroke="#F2B4A0" stroke-opacity=".7" stroke-width="1" stroke-dasharray="3 5"/></g>`;
  let fog = '';
  o.constraints.forEach((c, i) => {
    if (c !== null) return;
    const [x, y] = at(185, midAngle(i, n));
    fog += `<g class="cd-brouillard" filter="url(#pFlou)" fill="#E6ECF1"><ellipse cx="${f(x - 3)}" cy="${f(y - 43)}" rx="90" ry="46" opacity=".8"/><ellipse cx="${f(x - 53)}" cy="${f(y + 17)}" rx="70" ry="38" opacity=".7"/><ellipse cx="${f(x + 57)}" cy="${f(y + 27)}" rx="60" ry="40" opacity=".75"/></g>`;
  });
  let glow = '';
  if (o.target !== null && o.target !== undefined && o.mode === 'pose') {
    const d = sectorPath(o.target, n);
    glow = `<path class="cd-glow" d="${d}" fill="#F0CC82" fill-opacity=".2" stroke="#F0CC82" stroke-width="7" stroke-opacity=".35" filter="url(#pFlou)"/><path d="${d}" fill="none" stroke="#F0CC82" stroke-width="2.2"/>`;
  }
  const art = svg('-70 0 680 540', `<defs>${DEFS}</defs>${TERRAIN}${sectors}${TOP}${glow}${fog}`, {
    width: '680', height: '540', class: 'cd-plateau-svg', role: 'img',
    'aria-label': `Plateau : ${n} paliers en anneau autour du sommet, du camp de base à la neige, dans le sens horaire`,
  });
  root.append(art);

  // Zones cliquables : un secteur par palier, au clavier comme à la souris.
  if (o.mode === 'pose') {
    const hits = document.createElementNS(SVGNS, 'svg');
    hits.setAttribute('viewBox', '-70 0 680 540');
    hits.setAttribute('class', 'cd-hits');
    for (let i = 0; i < n; i++) {
      const p = document.createElementNS(SVGNS, 'path');
      p.setAttribute('d', sectorPath(i, n));
      p.setAttribute('class', `cd-hit${o.target === i ? ' is-target' : ''}`);
      p.dataset.palier = String(i);
      p.dataset.focus = `p${i}`;
      const cons = o.constraints[i];
      const what = cons === null || cons === undefined ? ' (contrainte cachée)' : cons.length ? ` : ${cons.map(constraintLabel).join(', ')}` : '';
      p.setAttribute('aria-label', `P${i + 1} · ${names[i]}${what}`);
      if (o.onPick) {
        const pick = o.onPick;
        p.setAttribute('role', 'button');
        p.setAttribute('tabindex', '0');
        p.addEventListener('click', () => pick(i));
        p.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); pick(i); } });
      } else p.setAttribute('aria-disabled', 'true');
      hits.append(p);
    }
    root.append(hits);
  }

  // Pastilles de contraintes autour de l'anneau.
  for (let i = 0; i < n; i++) {
    const m = midAngle(i, n);
    const [x, y] = pos(287, m);
    const chip = el('div', 'cd-chip');
    chip.dataset.chip = String(i);
    chip.style.left = `${clamp(x, 58, 622).toFixed(0)}px`;
    chip.style.top = `${clamp(y, 22, 518).toFixed(0)}px`;
    chip.append(el('b', '', `P${i + 1}`));
    const cons = o.constraints[i];
    if (cons === null || cons === undefined) {
      chip.classList.add('is-fog');
      chip.title = `P${i + 1} · ${names[i]} : contrainte cachée par le brouillard jusqu’à la 6e carte`;
      chip.append(fogIcon(30), el('span', '', '?'));
    } else {
      chip.title = `P${i + 1} · ${names[i]}${cons.length ? ` : ${cons.map(constraintLabel).join(', ')}` : ' : sans contrainte'}`;
      for (const c of cons) {
        chip.append(constraintIcon(c, 30));
        const t = constraintArt(c).text;
        if (t) chip.append(el('span', '', t));
      }
    }
    const v = o.verdicts?.[i];
    if (v === true || v === false) {
      const mark = el('i', v ? 'cd-ok' : 'cd-ko', v ? '✓' : '✕');
      mark.setAttribute('aria-label', v ? 'respectée' : 'non respectée');
      chip.append(mark);
    }
    root.append(chip);
  }

  const pill = el('div', 'cd-seam');
  pill.title = `P1 est le premier palier, P${n} le dernier : la cordée monte dans le sens horaire`;
  pill.append('◂ Départ ', el('i'), ' Arrivée ▸');
  root.append(pill);

  if (o.mode === 'vide') return root;

  // Cartes posées (en éventail si le palier en a plusieurs) et somme dessous.
  o.board.forEach((pal, i) => {
    const m = midAngle(i, n);
    const [x, y] = pos(188, m);
    const g = el('div', 'cd-pt');
    g.dataset.palier = String(i);
    g.style.left = `${x.toFixed(0)}px`;
    g.style.top = `${y.toFixed(0)}px`;
    const row = el('div', 'cd-pt-cartes');
    const k = pal.length + (o.slot && o.target === i ? 1 : 0);
    if (k > 1) row.style.setProperty('--chev', `${(Math.min(MC_W + 6, (130 - MC_W) / (k - 1)) - MC_W).toFixed(0)}px`);
    for (const c of pal) {
      if (o.air && cardKey(i, c) === o.air) { row.append(el('div', 'cd-mc cd-mc--air')); continue; }
      const seat = c.player === null ? null : o.seatOf(c.player);
      const who = c.player === null ? 'rocher' : o.nameOf(c.player);
      const label = c.card === null ? `Carte face cachée #${c.rank}, posée par ${who}` : `${c.card.v} ${c.card.c === 'noir' ? 'noire' : 'blanche'}${c.player === null ? ', rocher' : `, #${c.rank}, posée par ${who}`}${c.faceUp && c.player !== null ? ', indice' : ''}`;
      const mc = miniCard(c.card, seat, { hint: c.faceUp && c.player !== null, label });
      mc.dataset.key = cardKey(i, c);
      mc.title = label;
      mc.style.rotate = `${tilt(c.rank)}deg`;
      if (c.player === null) mc.classList.add('cd-mc--rocher');
      row.append(mc);
    }
    if (o.slot && o.target === i) row.append(el('div', 'cd-mc cd-mc--slot', '+'));
    g.append(row);
    if (o.mode === 'revelation' && pal.length) {
      const known = pal.filter((c) => c.card !== null && !(o.air && cardKey(i, c) === o.air));
      if (known.length) {
        const sum = known.reduce((t, c) => t + (c.card?.v ?? 0), 0);
        const som = el('div', `cd-som${known.length < pal.length ? ' is-partial' : ''}`, known.length < pal.length ? `Σ ${sum} + ?` : `Σ ${sum}`);
        som.dataset.sum = String(i);
        g.append(som);
      }
    }
    root.append(g);
  });
  return root;
}
