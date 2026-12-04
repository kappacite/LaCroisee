// Interface « Cordée » : transcription du canevas de direction artistique (écrans 1366×768, mis à l'échelle de la fenêtre).
// Hors du lot typé (DOM) ; couvert par main.test.ts.
import '@webgames/sdk/theme.css';
import './style.css';
import { connect, type GameClient } from '@webgames/sdk/client';
import type { PublicPlaced, View } from '../src/rules.ts';
import { constraintLabel, hasMod, satisfied, type Card, type Constraint, type Placed, type Scenario } from '../src/core.ts';
import { MOUNTAINS, SCENARIOS, modLabel, scenarioById } from '../src/scenarios.ts';
import { MC_W, MOD_NAME, MOD_SHORT, SEATS, bigCard, cardName, cardShort, constraintArt, constraintIcon, el, flipCard, modIcon, sharedDefs, svg, tilt, type Seat } from './art.ts';
import { PALIER_NAMES, boardEl, cardKey } from './board.ts';

type PV = Parameters<Parameters<GameClient<View>['onView']>[0]>[0];
const W = 1366;
const H = 768;
const reduced = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const plural = (k: number, s: string): string => `${k} ${s}${k > 1 ? 's' : ''}`;
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

function btn(text: string, cls: string, onclick?: () => void): HTMLButtonElement {
  const b = el('button', cls, text);
  b.type = 'button';
  if (onclick) b.onclick = onclick;
  return b;
}
const abs = <T extends HTMLElement>(e: T, css: string): T => { e.style.cssText += css; return e; };
const focusKey = <T extends HTMLElement>(e: T, k: string): T => { e.dataset.focus = k; return e; };

/** Cartes encore cachées, dans l'ordre de la révélation (du pied au sommet). */
function revealOrder(board: PublicPlaced[][]): Array<{ p: number; x: PublicPlaced }> {
  const out: Array<{ p: number; x: PublicPlaced }> = [];
  board.forEach((pal, p) => pal.forEach((x) => { if (!x.faceUp) out.push({ p, x }); }));
  return out;
}
const sumKnown = (pal: PublicPlaced[]): number => pal.reduce((t, c) => t + (c.card?.v ?? 0), 0);
const known = (pal: PublicPlaced[]): boolean => pal.every((c) => c.card !== null);

/** Verdicts déjà certains pendant la révélation : par palier et par paire de voisins (montée, arête). */
function liveVerdicts(v: View, sc: Scenario, players: string[]): { pal: (boolean | null)[]; pairs: (boolean | null)[] } {
  const b = v.board;
  const n = b.length;
  if (v.evaluation) {
    const f = v.evaluation.failures;
    return {
      pal: b.map((_, i) => !f.some((x) => x.palier === i && !x.label.startsWith(`P${i} et`))),
      pairs: b.map((_, i) => (i === 0 ? null : !f.some((x) => x.palier === i && x.label.startsWith(`P${i} et`)))),
    };
  }
  const all = b.every(known);
  const fake: Placed[][] = b.map((pal) => pal.map((c) => ({ card: c.card ?? { v: 0, c: 'noir' }, player: c.player, rank: c.rank, faceUp: c.faceUp })));
  const pal = b.map((p, i) => {
    if (p.length === 0) return false;
    let sure = true;
    for (const c of sc.constraints[i] ?? []) {
      const ok = c.k === 'closest' || c.k === 'holdsMax' || c.k === 'holdsMin' ? all : c.k === 'samePrev' ? known(p) && (i === 0 || known(b[i - 1] ?? [])) : known(p);
      if (!ok) { sure = false; continue; }
      if (!satisfied(c, i, fake, players)) return false;
    }
    return sure && known(p) ? true : null;
  });
  const desc = hasMod(sc, 'descente');
  const arete = hasMod(sc, 'arete');
  const pairs = b.map((p, i) => {
    if (i === 0 || i >= n || !known(p) || !known(b[i - 1] ?? [])) return null;
    const a = sumKnown(b[i - 1] ?? []);
    const s = sumKnown(p);
    return !(desc ? s > a : s < a) && !(arete && s === a);
  });
  return { pal, pairs };
}

export function mount(root: HTMLElement, client: GameClient<View>): void {
  root.classList.add('cd');
  const stage = el('div', 'cd-stage');
  root.replaceChildren(sharedDefs(), stage);

  const fit = (): void => {
    const w = root.clientWidth || window.innerWidth || W;
    const h = root.clientHeight || window.innerHeight || H;
    stage.style.setProperty('--s', String(Math.min(w / W, h / H)));
  };
  fit();
  if (typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(root);
  window.addEventListener('resize', fit);

  // État local de l'interface (jamais d'information cachée : tout vient de la vue).
  let last: PV | null = null;
  let selected: number | null = null;
  let target: number | null = null;
  let faceUp = false;
  let bivSel: number | null = null;
  let confirmEnd = false;
  let campSel: number | null = null;
  let review = false;
  let error = '';
  let errTimer: ReturnType<typeof setTimeout> | undefined;
  let round = ''; // scénario de la manche affichée
  let seenCards = new Set<string>();
  // Carte qui vient d'être posée : elle apparaît en grand au centre puis vole jusqu'à son palier.
  type Vol = { key: string; x: PublicPlaced; p: number; n: number; note: string };
  let volPrevu: Vol | null = null;
  const volants = new Set<string>();
  let nouvelles: string[] = [];
  const volLayer = el('div', 'cd-vol-layer');
  let prevRevealed = -1;
  let flip: { key: string; card: Card; rank: number; p: number; until: number } | null = null;
  let flipTimer: ReturnType<typeof setTimeout> | undefined;

  const rerender = (): void => { if (last) render(last); };
  const ids = (v: View): string[] => (client.players.length ? client.players.map((p) => p.id) : Object.keys(v.handCounts));
  const seatOf = (v: View) => (id: string): Seat | null => {
    const i = ids(v).indexOf(id);
    return i < 0 ? null : (SEATS[i % SEATS.length] as Seat);
  };
  const who = (v: View, id: string, me: string): HTMLElement => {
    const s = seatOf(v)(id);
    const span = el('span', 'cd-who', `${s?.shape ?? '•'} ${client.nameOf(id)}${id === me ? ' (toi)' : ''}`);
    if (s) span.style.color = s.color;
    return span;
  };
  const order = (v: View): string[] => Object.keys(v.handCounts);
  const nextOf = (v: View, sc: Scenario, from: string): string => {
    const o = order(v);
    const i = o.indexOf(from);
    return o[(i + (hasMod(sc, 'vent') ? -1 : 1) + o.length) % o.length] as string;
  };
  const twice = (first: () => void, then: () => void): void => { first(); then(); };

  function alertBox(cls = 'cd-alert'): HTMLElement | null {
    if (!error) return null;
    const a = el('div', cls, error);
    a.setAttribute('role', 'alert');
    return a;
  }
  function showError(msg: string): void {
    error = msg;
    clearTimeout(errTimer);
    errTimer = setTimeout(() => { error = ''; rerender(); }, 4000);
    rerender();
  }

  // --- en-têtes communs ------------------------------------------------------------------------
  function title(sc: Scenario, sub: string): HTMLElement {
    const d = el('div', 'cd-titre');
    d.append(el('div', 'cd-titre-nom', MOUNTAINS[sc.mountain - 1] ?? ''), el('div', 'cd-titre-sub', sub));
    return d;
  }
  const hintTotal = (v: View, sc: Scenario): number => (hasMod(sc, 'silence') ? 0 : v.budget);
  const hintsUsed = (v: View): number => v.board.flat().filter((c) => c.faceUp && c.player !== null).length;

  // --- 1 · carte de campagne -------------------------------------------------------------------
  const levelState = (v: View, id: string): 'g' | 'c' | 'v' => (v.won.includes(id) ? 'g' : v.unlocked.includes(id) ? 'c' : 'v');
  const mountainScs = (m: number): Scenario[] => SCENARIOS.filter((s) => s.mountain === m);
  const modNames = (m: number): string[] => [...new Set(mountainScs(m).flatMap((s) => s.mods.map((x) => MOD_NAME[x.k])))];
  const currentMountain = (v: View): number => {
    const sc = SCENARIOS.find((s) => v.unlocked.includes(s.id) && !v.won.includes(s.id));
    return sc ? sc.mountain : MOUNTAINS.length;
  };

  function panorama(v: View, cur: number): SVGSVGElement {
    const xs = [41, 122, 204, 285, 367, 448, 530, 611, 693, 774, 856, 937];
    const ys = [112, 106, 98, 90, 82, 72, 62, 52, 40, 30, 18, 10];
    let peaks = 'M0 168 V150';
    let snow = '';
    let flags = '';
    let shade = '';
    xs.forEach((x, i) => {
      const y = ys[i] as number;
      peaks += ` L${x} ${y} L${x + 41} 150`;
      const k = 7 + i * 0.8;
      snow += `M${x} ${y} L${(x - k).toFixed(0)} ${(y + k * 1.15).toFixed(0)} L${x} ${(y + k * 0.7).toFixed(0)} L${(x + k).toFixed(0)} ${(y + k * 1.2).toFixed(0)} Z `;
      const m = i + 1;
      if (mountainScs(m).every((s) => v.won.includes(s.id))) flags += `<path d="M${x} ${y} v-14 l9 4 l-9 4"/>`;
      if (levelState(v, `${m}-1`) === 'v') shade += `<path d="M${x - 41} 150 L${x} ${y} L${x + 41} 150 V168 H${x - 41} Z"/>`;
    });
    peaks += ' V168 Z';
    const cx = xs[cur - 1] ?? 0;
    const cy = ys[cur - 1] ?? 0;
    return svg('0 0 978 168', `<defs><linearGradient id="cCiel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2B3E52"/><stop offset="1" stop-color="#1A2633"/></linearGradient></defs>
<rect width="978" height="168" fill="url(#cCiel)"/><circle class="cd-lune" cx="860" cy="40" r="16" fill="#F3EFE6" opacity=".85"/>
<path d="M0 150 L40 120 L80 132 L130 104 L170 118 L230 92 L280 108 L330 80 L390 96 L450 66 L500 84 L560 54 L610 70 L670 40 L720 58 L780 30 L830 48 L890 22 L978 60 V168 H0 Z" fill="#3A5068" opacity=".6"/>
<path d="${peaks}" fill="#1C2A38" stroke="#5E7286" stroke-width="1"/><path d="${snow}" fill="#E8EDF1" opacity=".85"/>
<g fill="#D9A84E">${flags}</g><g fill="#0B1016" opacity=".45">${shade}</g>
<circle class="cd-pulse" cx="${cx}" cy="${cy}" r="9" fill="none" stroke="#7FC4D8" stroke-width="2"/><circle cx="${cx}" cy="${cy}" r="16" fill="none" stroke="#7FC4D8" stroke-opacity=".35" stroke-width="2"/>`,
    { class: 'cd-panorama', role: 'img', 'aria-label': 'Panorama des 12 montagnes, de la plus basse à la plus haute' });
  }

  function renderChoix(v: View, me: string): HTMLElement {
    const page = el('div', 'cd-screen cd-campagne');
    const cur = currentMountain(v);
    const sel = campSel ?? cur;
    const head = abs(el('header', 'cd-camp-head'), '');
    const left = el('div', 'cd-row');
    const count = el('span', 'cd-camp-count');
    count.append(el('b', '', String(v.won.length)), ` sommet${v.won.length > 1 ? 's' : ''} sur ${SCENARIOS.length}`);
    const bar = el('div', 'cd-bar cd-bar--camp');
    const fill = el('div', 'cd-bar-fill');
    fill.style.width = `${((v.won.length / SCENARIOS.length) * 100).toFixed(1)}%`;
    bar.append(fill);
    left.append(el('h1', 'cd-h1', 'Campagne'), count, bar);
    const team = el('div', 'cd-row cd-team');
    team.append(el('span', 'cd-muted', 'Cordée'));
    for (const id of ids(v)) {
      const s = seatOf(v)(id);
      const chip = el('span', 'cd-pill', `${s?.shape ?? ''} ${client.nameOf(id)}${id === me ? ' (toi)' : ''}`);
      if (s) { chip.style.color = s.color; chip.style.background = s.bg; }
      team.append(chip);
    }
    head.append(left, team);

    const grid = el('div', 'cd-camp-grid');
    for (let m = 1; m <= MOUNTAINS.length; m++) {
      const scs = mountainScs(m);
      const states = scs.map((s) => levelState(v, s.id));
      const locked = states[0] === 'v';
      const done = states.every((s) => s === 'g');
      const t = btn('', `cd-tuile${m === sel ? ' is-sel' : ''}${locked ? ' is-locked' : ''}`, () => { campSel = m; rerender(); });
      t.dataset.mountain = String(m);
      t.dataset.focus = `m${m}`;
      t.setAttribute('aria-pressed', String(m === sel));
      const curLvl = states.indexOf('c');
      t.setAttribute('aria-label', `${MOUNTAINS[m - 1]}, montagne ${m}${locked ? ', verrouillée' : done ? ', 4 niveaux gagnés' : curLvl >= 0 ? `, niveau ${curLvl + 1} en cours` : ''}`);
      const top = el('div', 'cd-tuile-top');
      top.append(el('span', 'cd-tuile-num', String(m)));
      if (locked) top.append(svg('0 0 14 16', '<rect x="1.5" y="7" width="11" height="8" rx="1.5" fill="none" stroke="#7D8892" stroke-width="1.5"/><path d="M4 7 V4.5 a3 3 0 0 1 6 0 V7" fill="none" stroke="#7D8892" stroke-width="1.5"/>', { width: '14', height: '16' }));
      const pips = el('div', 'cd-pips');
      states.forEach((s, k) => pips.append(el('span', `cd-pip cd-pip--${s}`, s === 'g' ? '✓' : s === 'c' ? '◎' : String(k + 1))));
      t.append(top, el('div', 'cd-tuile-nom', MOUNTAINS[m - 1] ?? ''), el('div', 'cd-tuile-mod', modNames(m).join(' · ') || 'Initiation'), pips);
      grid.append(t);
    }
    const legend = el('div', 'cd-legend');
    legend.innerHTML = '<span><span style="color:#F0CC82">✓</span> gagné</span><span><span style="color:#8DD3E6">◎</span> en cours</span><span>· verrouillé</span><span>Chaque montagne : 4 niveaux, débloqués un par un.</span>';

    // Panneau de la montagne choisie.
    const aside = el('aside', 'cd-camp-aside');
    const scs = mountainScs(sel);
    const states = scs.map((s) => levelState(v, s.id));
    const kicker = el('div', 'cd-kicker', `MONTAGNE ${sel}`);
    const h2 = el('h2', 'cd-camp-h2', MOUNTAINS[sel - 1] ?? '');
    const box = el('div', 'cd-modbox');
    const names = modNames(sel);
    box.append(el('div', 'cd-modbox-t', names.join(' · ') || 'Initiation'));
    const desc = el('div', 'cd-modbox-d');
    const lines = scs.flatMap((s) => s.mods.map((x) => `Niveau ${s.level} · ${modLabel(x)}`));
    if (lines.length) for (const l of lines) desc.append(el('div', '', l));
    else desc.textContent = 'Aucun danger particulier : apprenez à poser et à vous souvenir.';
    box.append(desc);
    const rows = el('div', 'cd-levels');
    let cta: { text: string; id: string } | null = null;
    scs.forEach((s, k) => {
      const st = states[k] as 'g' | 'c' | 'v';
      const retry = s.id === v.last && !v.lastWin && st !== 'g';
      const silence = hasMod(s, 'silence');
      const retryText = silence ? 'Réessayer (sans indice)' : `Réessayer (${plural(v.budget, 'indice')})`;
      const statut = st === 'g' ? 'Gagné' : retry ? `Chute · ${silence ? 'sans indice' : plural(v.budget, 'indice')}` : st === 'c' ? 'Disponible' : 'Verrouillé';
      const row = btn('', `cd-level cd-level--${st}${retry ? ' is-retry' : ''}`, () => { if (st !== 'v') client.act('choisir', { scenario: s.id }); });
      row.dataset.sc = s.id;
      row.dataset.focus = `sc${s.id}`;
      row.setAttribute('aria-disabled', String(st === 'v'));
      row.setAttribute('aria-label', `Montagne ${sel}, niveau ${s.level} : ${MOUNTAINS[sel - 1]}${st === 'g' ? ', gagné' : ''}${retry ? `, ${retryText}` : st === 'v' ? ', verrouillé' : ''}`);
      row.append(el('span', 'cd-level-n', `Niveau ${s.level}`), el('span', 'cd-level-s', statut));
      rows.append(row);
      if (st === 'c' && (!cta || retry)) cta = { text: retry ? retryText : `Gravir le niveau ${s.level}`, id: s.id };
    });
    if (!cta && states.every((s) => s === 'g')) cta = { text: 'Rejouer le niveau 4', id: (scs[3] as Scenario).id };
    const foot = el('div', 'cd-camp-foot');
    const prev = MOUNTAINS[sel - 2];
    const anyRetry = scs.some((s) => s.id === v.last && !v.lastWin && !v.won.includes(s.id));
    foot.append(el('div', 'cd-note', states[0] === 'v' ? `Gagne le niveau 4 de ${prev ?? 'la montagne précédente'} pour avancer.` : anyRetry ? 'Chaque chute donne un indice de plus, jusqu’à 7.' : states.every((s) => s === 'g') ? 'Montagne terminée. Rejouer ne change pas la progression.' : 'Les 4 niveaux se débloquent un par un.'));
    const c = cta as { text: string; id: string } | null;
    if (c) foot.append(focusKey(btn(c.text, 'cd-btn-or', () => client.act('choisir', { scenario: c.id })), 'cta'));
    const end = focusKey(btn(confirmEnd ? 'Confirmer la fin de la campagne' : 'Terminer la campagne', 'cd-btn-ghost cd-btn-small', () => {
      if (!confirmEnd) { confirmEnd = true; end.textContent = 'Confirmer la fin de la campagne'; return; }
      client.act('terminer', {});
    }), 'end');
    end.dataset.end = '';
    foot.append(end);
    aside.append(kicker, h2, box, rows, foot);
    page.append(head, panorama(v, cur), grid, legend, aside);
    const a = alertBox('cd-toast');
    if (a) page.append(a);
    return page;
  }

  // --- 2 · bivouac -----------------------------------------------------------------------------
  const smallCard = (c: Card | null): HTMLElement => {
    const d = el('div', `cd-sc ${c === null ? 'cd-sc--vide' : c.c === 'noir' ? 'cd-sc--noir' : 'cd-sc--blanc'}`);
    if (c) d.append(el('span', 'cd-sc-v', String(c.v)), el('span', 'cd-sc-s', c.c === 'noir' ? '●' : '○'));
    if (c) d.setAttribute('aria-label', cardName(c));
    return d;
  };

  function handRow(v: View, cls: string, w: number, can: boolean, sel: number | null, onPick: (i: number) => void): HTMLElement {
    const row = el('div', cls);
    row.dataset.hand = '';
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Ta main');
    // Main large : les cartes se chevauchent pour tenir dans ~700 px, entre l'étiquette et les raccourcis.
    const k = v.hand.length;
    if (k > 1) row.style.setProperty('--ecart', `${Math.max(-60, Math.min(18, (700 - k * w) / (k - 1))).toFixed(0)}px`); // un gap négatif serait ignoré
    v.hand.forEach((c, i) => {
      const b = btn('', `cd-hcard${can ? '' : ' is-dim'}`, () => { if (can) onPick(i); });
      b.setAttribute('aria-pressed', String(sel === i));
      b.setAttribute('aria-label', `Carte ${cardName(c)}`);
      b.disabled = !can;
      b.dataset.focus = `h${i}`;
      b.append(bigCard(c, w, { sel: sel === i }));
      b.addEventListener('pointermove', (e) => {
        if (reduced()) return;
        const r = b.getBoundingClientRect();
        const x = (e.clientX - r.left) / (r.width || 1) - 0.5;
        const y = (e.clientY - r.top) / (r.height || 1) - 0.5;
        b.style.setProperty('--ry', `${(x * 20).toFixed(1)}deg`);
        b.style.setProperty('--rx', `${(-y * 20).toFixed(1)}deg`);
        b.style.setProperty('--gx', `${(50 + x * 80).toFixed(0)}%`);
      });
      b.addEventListener('pointerleave', () => { b.style.removeProperty('--rx'); b.style.removeProperty('--ry'); b.style.removeProperty('--gx'); });
      row.append(b);
    });
    return row;
  }

  function renderBivouac(v: View, me: string, sc: Scenario): HTMLElement {
    const page = el('div', 'cd-screen cd-bivouac');
    const back = abs(el('div', 'cd-bivouac-plateau'), '');
    back.append(boardEl({ board: v.board, constraints: v.constraints, mode: 'vide', seatOf: seatOf(v), nameOf: client.nameOf }));
    const head = el('header', 'cd-head cd-head--plain');
    head.append(title(sc, `Niveau ${sc.level} · ${sc.mods.map((m) => MOD_NAME[m.k]).join(' · ')}`), el('div', 'cd-muted', `Indices : ${hintTotal(v, sc)}`));
    const intro = el('div', 'cd-bivouac-intro');
    intro.append(
      svg('0 0 54 40', '<path d="M4 38 L27 4 L50 38" fill="none" stroke="#D9A84E" stroke-width="2" stroke-linejoin="round"/><path d="M27 4 L27 38" stroke="#D9A84E" stroke-width="1.2" opacity=".6"/><path class="cd-feu" d="M20 38 Q27 26 34 38" fill="#F0A050" opacity=".9"/>', { width: '54', height: '40' }),
      el('h1', 'cd-h1 cd-h1--xl', 'Bivouac'),
      el('p', 'cd-lead', 'Avant le départ, chacun montre une carte de sa main à toute la cordée. La carte montrée reste dans ta main.'),
    );
    const mine = v.shown[me] ?? null;
    if (mine === null && bivSel !== null && bivSel >= v.hand.length) bivSel = null;
    const hand = handRow(v, 'cd-bivouac-main', 128, mine === null, mine === null ? bivSel : null, (i) => { bivSel = i; rerender(); });
    const zone = el('div', 'cd-bivouac-zone');
    if (mine === null) {
      const c = bivSel === null ? null : (v.hand[bivSel] ?? null);
      const b = focusKey(btn(c ? `Montrer le ${cardName(c)}` : 'Choisis une carte à montrer', `cd-btn-or cd-btn-wide${c ? '' : ' is-off'}`, () => {
        if (bivSel === null) { showError("Choisis d'abord la carte que tu veux montrer."); return; }
        client.act('montrer', { card: bivSel });
      }), 'montrer');
      zone.append(b);
    } else {
      const waiting = order(v).filter((p) => (v.shown[p] ?? null) === null).map((p) => client.nameOf(p));
      const ok = el('div', 'cd-okbox');
      ok.append(el('span', 'cd-ok-mark', '✓'), `Tu as montré le ${cardName(mine)}.${waiting.length ? ` On attend ${waiting.join(', ')}.` : ''}`);
      zone.append(ok);
    }
    const a = alertBox();
    if (a) zone.append(a);
    const shown = el('div', 'cd-shown');
    shown.dataset.shown = '';
    shown.setAttribute('aria-live', 'polite');
    shown.style.gridTemplateColumns = `repeat(${Math.max(1, order(v).length)}, minmax(0, 1fr))`;
    for (const p of order(v)) {
      const c = v.shown[p] ?? null;
      const s = seatOf(v)(p);
      const item = el('div', `cd-shown-item${p === me ? ' is-me' : ''}`);
      const shape = el('span', 'cd-shape', s?.shape ?? '•');
      if (s) shape.style.color = s.color;
      const txt = el('div', 'cd-grow');
      txt.append(el('div', 'cd-name', `${client.nameOf(p)}${p === me ? ' (toi)' : ''}`), el('div', 'cd-sub', c ? `a montré ${cardShort(c)}` : 'choisit…'));
      item.append(shape, txt, smallCard(c));
      shown.append(item);
    }
    zone.append(shown);
    page.append(back, el('div', 'cd-bivouac-lueur'), head, intro, hand, zone, el('div', 'cd-foot-hint', '← → choisir · Entrée montrer · La partie commence quand toute la cordée a montré sa carte.'));
    return page;
  }

  // --- 3 · pose --------------------------------------------------------------------------------
  function modPill(sc: Scenario): HTMLElement {
    const pill = el('div', 'cd-modpill');
    const mods = sc.mods;
    if (mods.length === 0) {
      pill.append(modIcon({ k: 'montee' }, 22), el('b', '', 'Montée'), el('span', '', 'les sommes montent de P1 au sommet'));
    } else {
      for (const m of mods.slice(0, 3)) pill.append(modIcon(m, 22));
      pill.append(el('b', '', mods.map((m) => MOD_NAME[m.k]).join(' · ')));
      if (mods.length === 1) pill.append(el('span', '', MOD_SHORT[(mods[0] as (typeof mods)[number]).k]));
      pill.title = mods.map(modLabel).join(' · ');
    }
    return pill;
  }

  function hintGauge(v: View, sc: Scenario): HTMLElement {
    const total = hintTotal(v, sc);
    const g = el('div', 'cd-gauge');
    if (total === 0) { g.append(el('span', 'cd-muted', 'Silence : aucun indice')); return g; }
    g.setAttribute('aria-label', `${plural(v.hintsLeft, 'indice')} restant${v.hintsLeft > 1 ? 's' : ''} sur ${total}`);
    g.append(el('span', 'cd-muted', 'Indices'));
    for (let i = 0; i < total; i++) g.append(el('span', i < v.hintsLeft ? 'cd-losange' : 'cd-losange is-used'));
    g.append(el('span', 'cd-gauge-n', `${v.hintsLeft}/${total}`));
    return g;
  }

  function renderPose(v: View, me: string, active: string[], sc: Scenario): HTMLElement {
    const page = el('div', 'cd-screen cd-pose');
    const can = active.includes(me) && v.hand.length > 0;
    const n = v.board.length;
    const names = PALIER_NAMES(n);
    if (selected !== null && selected >= v.hand.length) selected = null;
    if (target !== null && target >= n) target = null;
    if (v.hintsLeft <= 0) faceUp = false;

    const head = el('header', 'cd-head');
    const retry = v.last === sc.id && !v.lastWin;
    head.append(title(sc, `Niveau ${sc.level} sur 4${retry ? ' · nouvelle tentative' : ''}`), modPill(sc), hintGauge(v, sc));

    // La cordée.
    const left = el('aside', 'cd-aside cd-aside--g');
    const lh = el('div', 'cd-aside-head');
    const vent = hasMod(sc, 'vent');
    const sens = el('div', 'cd-sens');
    sens.append(svg('0 0 16 16', vent ? '<path d="M3 8 A5 5 0 1 0 8 3" fill="none" stroke="#D9A84E" stroke-width="1.6"/><path d="M9 0.5 L6 3 L9 5.5" fill="none" stroke="#D9A84E" stroke-width="1.6"/>' : '<path d="M13 8 A5 5 0 1 1 8 3" fill="none" stroke="#D9A84E" stroke-width="1.6"/><path d="M7 0.5 L10 3 L7 5.5" fill="none" stroke="#D9A84E" stroke-width="1.6"/>', { width: '16', height: '16' }), vent ? 'Sens antihoraire' : 'Sens horaire');
    lh.append(el('h2', 'cd-h2', 'La cordée'), sens);
    left.append(lh);
    const flat = v.board.flat().filter((c) => c.player !== null);
    const lastCard = flat.reduce<PublicPlaced | null>((a, c) => (!a || c.rank > a.rank ? c : a), null);
    for (const p of order(v)) {
      const s = seatOf(v)(p);
      const on = v.turn === p;
      const row = el('div', `cd-player${on ? ' is-on' : ''}`);
      row.dataset.player = p;
      const sh = el('span', 'cd-player-shape', s?.shape ?? '•');
      if (s) { sh.style.color = s.color; sh.style.background = s.bg; }
      const txt = el('div', 'cd-grow');
      const nm = el('div', 'cd-name', client.nameOf(p));
      if (p === me) nm.append(el('span', 'cd-muted', ' (toi)'));
      const k = v.handCounts[p] ?? 0;
      const shownC = v.shown[p] ?? null;
      const subText = on ? (p === me ? 'À toi de poser' : 'Doit poser') : `${plural(k, 'carte')} en main${lastCard?.player === p ? ` · vient de poser #${lastCard.rank}` : ''}`;
      txt.append(nm, el('div', on ? 'cd-sub is-on' : 'cd-sub', subText));
      if (shownC) txt.append(el('div', 'cd-sub', `a montré ${cardShort(shownC)}`));
      const backs = el('span', 'cd-backs');
      for (let i = 0; i < Math.min(k, 6); i++) backs.append(el('span', 'cd-back'));
      row.append(sh, txt, backs);
      left.append(row);
    }
    const live = el('div', 'cd-live');
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    live.textContent = v.turn === null ? 'Premier joueur libre : n’importe qui peut poser la première carte.'
      : v.turn === me ? `C'est ton tour, ${client.nameOf(me)}. Ensuite : ${client.nameOf(nextOf(v, sc, me))}.`
        : `${client.nameOf(v.turn)} pose. Ensuite : ${client.nameOf(nextOf(v, sc, v.turn))}.`;
    const prog = el('div', 'cd-prog');
    const pl = el('div', 'cd-prog-l');
    pl.append(el('span', '', 'Cartes posées'), el('span', 'cd-prog-n', `${v.placed} / 12`));
    const bar = el('div', 'cd-bar');
    const fill = el('div', 'cd-bar-fill');
    fill.style.width = `${((v.placed / 12) * 100).toFixed(1)}%`;
    bar.append(fill);
    prog.append(pl, bar);
    left.append(live, prog);

    // Plateau.
    const plateau = el('div', 'cd-pose-plateau');
    const b = boardEl({
      board: v.board, constraints: v.constraints, mode: 'pose', seatOf: seatOf(v), nameOf: client.nameOf,
      target, slot: can && selected !== null && target !== null,
      onPick: can ? (p) => { target = p; rerender(); } : null,
    });
    plateau.append(b);

    // Ton coup.
    const right = el('aside', 'cd-aside cd-aside--d');
    right.append(el('h2', 'cd-h2', 'Ton coup'));
    const steps = el('div', 'cd-steps');
    const choisie = selected === null ? null : (v.hand[selected] ?? null);
    const step = (num: string, done: boolean, node: (string | Node)[]): HTMLElement => {
      const s = el('div', 'cd-step');
      const t = el('span');
      t.append(...node);
      s.append(el('span', `cd-step-n${done ? ' is-done' : ''}`, num), t);
      return s;
    };
    if (can) {
      steps.append(step('1', choisie !== null, [choisie ? `Carte choisie : ${cardName(choisie)}` : 'Choisis une carte dans ta main.']));
      const t2: (string | Node)[] = [`Choisis un palier : clic, ou touches 1 à ${n}.`];
      if (target !== null) t2.push(' ', el('b', 'cd-or', `P${target + 1} · ${names[target]}`));
      steps.append(step('2', target !== null, t2));
    } else {
      steps.append(el('div', 'cd-wait', v.turn ? `Attends ton tour : ${client.nameOf(v.turn)} pose.` : 'Attends : aucune carte en main.'));
    }
    const silence = hintTotal(v, sc) === 0;
    const tog = focusKey(btn('', `cd-toggle${faceUp ? ' is-on' : ''}`, () => { faceUp = !faceUp; rerender(); }), 'hint');
    tog.dataset.toggle = '';
    tog.setAttribute('aria-pressed', String(faceUp));
    tog.disabled = !can || v.hintsLeft <= 0;
    const piste = el('span', 'cd-piste');
    piste.append(el('span', 'cd-pouce'));
    const tt = el('span');
    tt.append(el('span', 'cd-toggle-t', 'Poser face visible'), el('span', 'cd-toggle-s', silence ? 'Silence : aucun indice' : v.hintsLeft > 0 ? `Coûte 1 indice · il en reste ${v.hintsLeft}` : 'Plus d’indice disponible'));
    tog.append(piste, tt);
    const doPose = (): void => {
      if (!can) return;
      if (selected === null) { showError("Choisis d'abord une carte dans ta main."); return; }
      if (target === null) { showError("Choisis d'abord un palier sur la montagne."); return; }
      client.act('poser', { card: selected, palier: target, faceUp });
      selected = null;
      target = null;
      faceUp = false;
    };
    const pose = focusKey(btn(target !== null ? `Poser sur P${target + 1}` : 'Poser', 'cd-btn-or', doPose), 'poser');
    pose.dataset.poser = '';
    pose.disabled = !can;
    right.append(steps, tog, pose);
    const a = alertBox();
    if (a) right.append(a);
    const rule = el('div', 'cd-rule');
    rule.append(el('b', '', 'Pour gagner : '), `un palier jamais vide, des sommes qui ${hasMod(sc, 'descente') ? 'descendent' : 'montent'} de P1 à P${n}${hasMod(sc, 'arete') ? ' sans égalité entre voisins' : ''}, et chaque contrainte respectée.`);
    right.append(rule);

    const hand = handRow(v, 'cd-pose-main', 124, can, selected, (i) => { selected = selected === i ? null : i; rerender(); });
    const lab = el('div', 'cd-main-label', `TA MAIN · ${v.hand.length} CARTE${v.hand.length > 1 ? 'S' : ''}`);
    page.append(head, left, plateau, right, hand, lab, el('div', 'cd-keys', `← → carte · 1–${n} palier · Entrée poser · V face visible`));
    (page as HTMLElement & { _pose?: () => void })._pose = doPose;
    return page;
  }

  // --- 4a · révélation -------------------------------------------------------------------------
  const BARS: Array<[string, string]> = [['#5C9A6A', '#2E4C37'], ['#A4B46A', '#55644C'], ['#B3A68A', '#6F6D66'], ['#9A9BA3', '#57554F'], ['#A8D4E6', '#5E7286'], ['#FFFFFF', '#B9C6D0']];

  function checkRow(i: number | null, status: boolean | null | 'cur', nodes: Node[], extra = ''): HTMLElement {
    const r = el('div', `cd-ck${status === 'cur' ? ' is-cur' : status === null ? ' is-wait' : ''}`);
    const mark = el('i', status === true ? 'cd-ok' : status === false ? 'cd-ko' : status === 'cur' ? 'cd-cur' : 'cd-none', status === true ? '✓' : status === false ? '✕' : status === 'cur' ? '…' : '');
    r.append(mark);
    if (i !== null) r.append(el('b', '', `P${i + 1}`));
    r.append(...nodes);
    if (extra) r.append(el('span', 'cd-ck-x', extra));
    return r;
  }

  function renderRevelation(v: View, me: string, sc: Scenario, players: string[], reviewMode: boolean): HTMLElement {
    const page = el('div', 'cd-screen cd-revelation');
    const n = v.board.length;
    const names = PALIER_NAMES(n);
    const seq = revealOrder(v.board);
    const nextC = seq[v.revealed] ?? null;
    const prevC = v.revealed > 0 ? (seq[v.revealed - 1] ?? null) : null;
    const now = Date.now();
    const anim = flip && flip.until > now ? flip : null;
    const air = anim ? anim.key : nextC ? cardKey(nextC.p, nextC.x) : null;
    const focusP = anim ? anim.p : nextC ? nextC.p : -1;
    const ver = liveVerdicts(v, sc, players);

    const head = el('header', 'cd-head');
    const used = hintsUsed(v);
    head.append(title(sc, `Niveau ${sc.level} · ${reviewMode ? 'Plateau révélé' : 'Révélation'}`), el('div', 'cd-revel-kicker', 'DU PIED AU SOMMET'), el('div', 'cd-muted', `Indices utilisés : ${used}`));

    const plateau = el('div', 'cd-revel-plateau');
    plateau.append(boardEl({ board: v.board, constraints: v.constraints, mode: 'revelation', seatOf: seatOf(v), nameOf: client.nameOf, air: reviewMode ? null : air, verdicts: ver.pal.map((x, i) => (v.evaluation || reviewMode ? x : known(v.board[i] ?? []) ? x : null)) }));
    const vignette = el('div', 'cd-revel-vignette');

    // Carte au centre : retournement de la dernière carte, ou la suivante en attente.
    const center = el('div', 'cd-revel-centre');
    if (!reviewMode && (anim || nextC)) {
      center.append(el('div', 'cd-halo'), el('div', 'cd-paillettes'));
      const persp = el('div', 'cd-persp');
      if (anim) {
        const fc = flipCard(anim.card, 150, anim.rank);
        fc.classList.add('is-flipping');
        persp.append(fc);
      } else if (nextC) {
        const wrap = el('div', 'cd-attente');
        wrap.append(bigCard(null, 150, { rank: nextC.x.rank }));
        persp.append(wrap);
      }
      const c = anim ? { p: anim.p, player: v.board[anim.p]?.find((x) => x.rank === anim.rank)?.player ?? null, rank: anim.rank } : { p: (nextC as { p: number }).p, player: (nextC as { x: PublicPlaced }).x.player, rank: (nextC as { x: PublicPlaced }).x.rank };
      const cap = el('div', 'cd-revel-cap');
      cap.append(el('div', 'cd-kicker', `P${c.p + 1} · ${(names[c.p] ?? '').toUpperCase()}`));
      const line = el('div', 'cd-sub2', `carte #${c.rank}${c.player ? ' de ' : ''}`);
      if (c.player) line.append(who(v, c.player, me));
      cap.append(line);
      center.append(persp, cap);
    }

    // Contraintes.
    const left = el('aside', 'cd-aside cd-aside--g cd-checks');
    left.append(el('h2', 'cd-h2', 'Contraintes'));
    for (let i = 0; i < n; i++) {
      const cons = v.constraints[i] ?? [];
      const nodes: Node[] = [];
      for (const c of cons) {
        nodes.push(constraintIcon(c, 28));
        const t = constraintArt(c).text;
        if (t) nodes.push(el('span', 'cd-par', t));
      }
      if (!cons.length) nodes.push(el('span', 'cd-muted cd-small', 'jamais vide'));
      const pal = v.board[i] ?? [];
      const st: boolean | null | 'cur' = ver.pal[i] === false ? false : ver.pal[i] === true && known(pal) && !(anim && anim.p === i) ? true : i === focusP ? 'cur' : null;
      const partial = pal.some((c) => c.card !== null) && !known(pal) ? `${sumKnown(pal)} + ?` : '';
      const row = checkRow(i, st, nodes, i === focusP ? partial : '');
      row.title = `P${i + 1} : ${cons.length ? cons.map(constraintLabel).join(', ') : 'au moins une carte'}`;
      left.append(row);
    }
    const pairsOk = ver.pairs.every((x) => x !== false);
    const pairsDone = ver.pairs.slice(1).every((x) => x !== null);
    const ruleNodes: Node[] = [];
    for (const m of sc.mods.filter((x) => x.k === 'arete' || x.k === 'descente')) ruleNodes.push(modIcon(m, 28));
    if (!hasMod(sc, 'descente')) ruleNodes.push(modIcon({ k: 'montee' }, 28));
    const ruleRow = checkRow(null, pairsOk, ruleNodes, pairsOk && !pairsDone ? 'jusqu’ici' : '');
    ruleRow.classList.add('cd-ck--regle');
    ruleRow.title = `${hasMod(sc, 'descente') ? 'Les sommes descendent' : 'Les sommes montent'}${hasMod(sc, 'arete') ? ', sans égalité entre voisins' : ''}`;
    left.append(ruleRow);

    // La montée.
    const right = el('aside', 'cd-aside cd-aside--d');
    right.append(el('h2', 'cd-h2', hasMod(sc, 'descente') ? 'La descente' : 'La montée'), el('p', 'cd-small cd-muted cd-mb', hasMod(sc, 'descente') ? 'Chaque palier doit rester sous le précédent.' : 'Chaque palier doit dépasser le précédent.'));
    const sums = v.board.map(sumKnown);
    const scale = Math.min(10, 200 / Math.max(20, ...sums));
    const chart = el('div', 'cd-chart');
    chart.setAttribute('role', 'img');
    chart.setAttribute('aria-label', `Sommes : ${v.board.map((pal, i) => `P${i + 1} ${known(pal) ? sums[i] : pal.some((c) => c.card) ? `au moins ${sums[i]}` : 'inconnue'}`).join(', ')}`);
    const labels = el('div', 'cd-chart-l');
    v.board.forEach((pal, i) => {
      const col = el('div', 'cd-col');
      const full = known(pal) && pal.length > 0 && !(anim && anim.p === i);
      const some = pal.some((c) => c.card !== null);
      const bar = el('div', 'cd-colbar');
      if (full) {
        const [a, b] = BARS[i + (n === 5 && i === 4 ? 1 : 0)] as [string, string];
        bar.style.cssText = `height:${Math.max(6, sums[i]! * scale).toFixed(0)}px;background:linear-gradient(180deg,${a},${b})`;
        col.append(el('span', 'cd-col-v', String(sums[i])), bar);
      } else if (some) {
        bar.classList.add('is-partial');
        bar.style.height = `${Math.max(6, sums[i]! * scale).toFixed(0)}px`;
        col.append(el('span', 'cd-col-v cd-or', `${sums[i]}+`), bar);
      } else {
        bar.classList.add('is-unknown');
        col.append(el('span', 'cd-col-v cd-muted2', '?'), bar);
      }
      chart.append(col);
      labels.append(el('span', i === focusP ? 'cd-or' : '', `P${i + 1}`));
    });
    const live = el('div', 'cd-live');
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    if (reviewMode || v.evaluation) live.textContent = v.evaluation?.win ? 'Toutes les cartes sont révélées : la cordée a atteint le sommet.' : 'Toutes les cartes sont révélées.';
    else if (prevC && prevC.x.card) {
      live.append(`Carte #${prevC.x.rank} retournée : `, el('b', prevC.x.card.c === 'noir' ? 'cd-or' : '', cardName(prevC.x.card)), `. P${prevC.p + 1} vaut ${sums[prevC.p]}${known(v.board[prevC.p] ?? []) ? '' : ' pour l’instant'}.`);
    } else live.textContent = 'Retournez les cartes une par une, du pied au sommet.';
    right.append(chart, labels, live);

    // Bas : progression et bouton.
    const foot = el('div', 'cd-revel-foot');
    const ticks = el('div', 'cd-ticks');
    ticks.setAttribute('aria-label', `Carte ${Math.min(v.revealed + 1, seq.length)} sur ${seq.length}`);
    seq.forEach((_, i) => ticks.append(el('span', i < v.revealed ? 'is-done' : i === v.revealed ? 'is-cur' : '')));
    ticks.append(el('span', 'cd-ticks-n', `${v.revealed} / ${seq.length}`));
    foot.append(ticks);
    if (reviewMode) {
      foot.append(focusKey(btn('Retour au verdict', 'cd-btn-or cd-btn-wide', () => { review = false; rerender(); }), 'next'));
    } else if (nextC) {
      const b = focusKey(btn('', 'cd-btn-or cd-btn-wide', () => client.act('suivant', {})), 'next');
      b.dataset.suivant = '';
      b.append('Retourner la suivante ', el('span', 'cd-btn-hint', '· Espace'));
      foot.append(b);
    }
    page.append(head, plateau, vignette, center, left, right, foot);
    const a = alertBox('cd-toast');
    if (a) page.append(a);
    return page;
  }

  // --- 4b · sommet atteint ---------------------------------------------------------------------
  function sumsRow(v: View, bad: Set<number>): HTMLElement {
    const row = el('div', 'cd-sums');
    const sums = v.board.map(sumKnown);
    row.setAttribute('role', 'img');
    row.setAttribute('aria-label', `Sommes des paliers : ${sums.join(', ')}${bad.size ? `. La règle casse entre ${[...bad].map((i) => `P${i} et P${i + 1}`).join(', ')}.` : ''}`);
    sums.forEach((s, i) => {
      if (i > 0) row.append(el('span', bad.has(i) ? 'cd-sep is-bad' : 'cd-sep', bad.has(i) ? '✕' : '›'));
      const p = el('div', 'cd-sum');
      const b = el('b', bad.has(i) ? 'is-bad is-wavy' : bad.has(i + 1) ? 'is-bad' : i === sums.length - 1 ? 'is-top' : '', String(s));
      p.append(b, `P${i + 1}`);
      row.append(p);
    });
    return row;
  }

  function renderVictoire(v: View, me: string, sc: Scenario): HTMLElement {
    const page = el('div', 'cd-screen cd-victoire');
    const back = el('div', 'cd-victoire-plateau');
    back.append(boardEl({ board: v.board, constraints: v.constraints, mode: 'vide', seatOf: seatOf(v), nameOf: client.nameOf }));
    const hero = el('div', 'cd-hero');
    hero.append(el('div', 'cd-hero-k', `${(MOUNTAINS[sc.mountain - 1] ?? '').toUpperCase()} · NIVEAU ${sc.level}`), el('h1', 'cd-hero-t', 'Sommet atteint !'), el('p', 'cd-hero-p', 'La cordée est arrivée en haut.'));
    hero.setAttribute('role', 'status');
    const panel = el('div', 'cd-verdict cd-verdict--win');
    const nCons = sc.constraints.reduce((t, c) => t + c.length, 0);
    const stats = el('div', 'cd-stats');
    const ok = (t: string): HTMLElement => { const s = el('span'); s.append(el('b', 'cd-vert', '✓'), ` ${t}`); return s; };
    stats.append(ok(nCons ? `${plural(nCons, 'contrainte')} tenue${nCons > 1 ? 's' : ''}` : 'Aucun palier vide'));
    stats.append(ok(hasMod(sc, 'arete') ? 'Arête : aucune égalité' : hasMod(sc, 'descente') ? 'Descente tenue' : 'Montée régulière'));
    const total = hintTotal(v, sc);
    const hs = el('span', '', total ? 'Indices utilisés : ' : 'Silence : ');
    hs.append(el('b', '', total ? `${hintsUsed(v)} sur ${total}` : 'aucun indice'));
    stats.append(hs);
    const idx = SCENARIOS.findIndex((s) => s.id === sc.id);
    const next = SCENARIOS[idx + 1];
    const btns = el('div', 'cd-btns');
    const cont = next
      ? btn(next.mountain !== sc.mountain ? `${MOUNTAINS[next.mountain - 1]} débloquée · Continuer` : `Niveau ${next.level} ${v.unlocked.includes(next.id) ? 'suivant' : 'débloqué'} · Continuer`, 'cd-btn-or', () => twice(() => client.act('continuer', {}), () => client.act('choisir', { scenario: next.id })))
      : btn('Continuer', 'cd-btn-or', () => client.act('continuer', {}));
    btns.append(focusKey(cont, 'next'), focusKey(btn('Carte de campagne', 'cd-btn-ghost', () => client.act('continuer', {})), 'camp'));
    panel.append(sumsRow(v, new Set()), el('div', 'cd-hr'), stats, btns);
    const others = order(v).filter((p) => p !== me).map((p) => client.nameOf(p));
    const nb = v.won.length + (v.won.includes(sc.id) ? 0 : 1);
    const foot = el('div', 'cd-foot-note', `${others.length ? `${others.join(', ')} et toi avez` : 'Tu as'} gravi ${nb} sommet${nb > 1 ? 's' : ''} sur ${SCENARIOS.length}.`);
    foot.setAttribute('aria-live', 'polite');
    page.append(back, el('div', 'cd-rayons'), el('div', 'cd-lumiere'), el('div', 'cd-flocons'), hero, panel, foot);
    const a = alertBox('cd-toast');
    if (a) page.append(a);
    return page;
  }

  // --- 4c · la cordée a chuté ------------------------------------------------------------------
  function failureRow(v: View, me: string, sc: Scenario, f: { palier: number | null; label: string }): HTMLElement {
    const row = el('div', 'cd-fail');
    row.append(el('span', 'cd-fail-x', '✕'));
    const body = el('div');
    const t = el('div', 'cd-fail-t');
    const d = el('div', 'cd-fail-d');
    const i = f.palier ?? 0;
    const pal = v.board[i] ?? [];
    const sums = v.board.map(sumKnown);
    if (f.palier !== null && f.label.startsWith(`P${i} et`)) {
      const ar = f.label.includes('arête');
      t.append(`P${i} → P${i + 1} `, modIcon(ar ? { k: 'arete' } : hasMod(sc, 'descente') ? { k: 'descente' } : { k: 'montee' }, 26));
      d.textContent = ar ? `P${i} et P${i + 1} valent tous deux ${sums[i]}. Deux paliers voisins ne peuvent pas être égaux.`
        : hasMod(sc, 'descente') ? `P${i + 1} vaut ${sums[i]}, plus que les ${sums[i - 1]} de P${i}. Les sommes doivent descendre.`
          : `P${i + 1} vaut ${sums[i]}, moins que les ${sums[i - 1]} de P${i}. Les sommes doivent monter.`;
    } else if (f.label.endsWith('palier vide')) {
      t.append(`P${i + 1}`);
      d.textContent = 'Aucune carte n’y a été posée : un palier ne doit jamais rester vide.';
    } else {
      const c: Constraint | undefined = (sc.constraints[i] ?? []).find((x) => f.label === `P${i + 1} : ${constraintLabel(x)}`);
      t.append(`P${i + 1} `);
      if (c) t.append(constraintIcon(c, 26));
      t.title = f.label;
      if (c?.k === 'onePlayer' || c?.k === 'everyPlayer') {
        const ps = [...new Set(pal.map((x) => x.player).filter((x): x is string => x !== null))];
        d.append(c.k === 'onePlayer' ? 'Plusieurs joueurs y ont posé : ' : `${capital(constraintLabel(c))}. Seulement : `);
        ps.forEach((p, k) => { if (k) d.append(k === ps.length - 1 ? ' et ' : ', '); d.append(who(v, p, me)); });
        d.append('.');
      } else {
        const cards = pal.map((x) => (x.card ? cardShort(x.card) : '?')).join(' + ');
        d.textContent = `${capital(c ? constraintLabel(c) : f.label.replace(/^P\d+ : /, ''))}. Cartes : ${cards || 'aucune'} = ${sums[i]}.`;
      }
    }
    body.append(t, d);
    row.append(body);
    return row;
  }

  function renderDefaite(v: View, me: string, sc: Scenario): HTMLElement {
    const page = el('div', 'cd-screen cd-defaite');
    const back = el('div', 'cd-defaite-plateau');
    back.append(boardEl({ board: v.board, constraints: v.constraints, mode: 'vide', seatOf: seatOf(v), nameOf: client.nameOf }));
    const crack = svg('0 0 1366 768', `<path d="M560 120 L610 210 L590 260 L650 330 L630 400 L700 470 L680 560 L730 660" fill="none" stroke="#050709" stroke-width="5" stroke-linejoin="bevel"/>
<path class="cd-fissure" d="M560 120 L610 210 L590 260 L650 330 L630 400 L700 470 L680 560 L730 660" fill="none" stroke="#D0613F" stroke-opacity=".5" stroke-width="1.2"/>
<g class="cd-rochers" fill="#5E5A53" stroke="#2A2824" stroke-width="1.5"><path d="M880 150 l26 -8 l14 18 l-8 24 l-28 4 l-12 -18 Z"/><path d="M944 260 l18 -4 l8 14 l-10 14 l-18 -2 Z"/><path d="M410 300 l22 -10 l16 14 l-6 22 l-24 2 Z"/><path d="M860 420 l34 -6 l14 22 l-14 26 l-32 -2 l-10 -22 Z"/><path d="M470 470 l14 -2 l6 10 l-8 10 l-12 -4 Z"/><path d="M1010 520 l20 -6 l10 14 l-8 16 l-20 -2 Z"/></g>
<g fill="#7A756C"><circle cx="905" cy="215" r="3"/><circle cx="925" cy="330" r="2.5"/><circle cx="445" cy="380" r="3"/><circle cx="890" cy="500" r="2"/><circle cx="980" cy="600" r="3"/></g>`, { class: 'cd-eboulis', width: '1366', height: '768' });
    const hero = el('div', 'cd-hero cd-hero--chute');
    hero.append(el('div', 'cd-hero-k', `${(MOUNTAINS[sc.mountain - 1] ?? '').toUpperCase()} · NIVEAU ${sc.level}`), el('h1', 'cd-hero-t', 'La cordée a chuté'));
    const ev = v.evaluation as NonNullable<View['evaluation']>;
    const panel = el('section', 'cd-verdict cd-verdict--chute');
    panel.setAttribute('role', 'alert');
    const bad = new Set(ev.failures.filter((f) => f.palier !== null && f.label.startsWith(`P${f.palier} et`)).map((f) => f.palier as number));
    panel.append(sumsRow(v, bad), el('div', 'cd-hr'), el('h2', 'cd-fails-h', `${ev.failures.length} CONTRAINTE${ev.failures.length > 1 ? 'S' : ''} NON RESPECTÉE${ev.failures.length > 1 ? 'S' : ''}`));
    const list = el('div', 'cd-fails');
    list.dataset.failures = '';
    for (const f of ev.failures.slice(0, 3)) list.append(failureRow(v, me, sc, f));
    if (ev.failures.length > 3) {
      const more = el('div', 'cd-fails-more', `Et aussi : ${ev.failures.slice(3).map((f) => f.label).join(' · ')}`);
      list.append(more);
    }
    const silence = hasMod(sc, 'silence');
    const nextBudget = silence ? 0 : Math.min(7, v.budget + 1);
    const btns = el('div', 'cd-btns');
    btns.append(
      focusKey(btn(silence ? 'Réessayer (sans indice)' : `Réessayer (${plural(nextBudget, 'indice')})`, 'cd-btn-or', () => twice(() => client.act('continuer', {}), () => client.act('choisir', { scenario: sc.id }))), 'next'),
      focusKey(btn('Revoir le plateau', 'cd-btn-ghost', () => { review = true; rerender(); }), 'review'),
      focusKey(btn('Carte de campagne', 'cd-btn-ghost', () => client.act('continuer', {})), 'camp'),
    );
    panel.append(list, btns);
    page.append(back, crack, el('div', 'cd-poussiere'), el('div', 'cd-vignette-chute'), hero, panel, el('div', 'cd-foot-note', silence ? 'Silence : même après une chute, aucun indice.' : 'Chaque chute ajoute un indice pour la prochaine tentative, jusqu’à 7.'));
    const a = alertBox('cd-toast');
    if (a) page.append(a);
    return page;
  }

  // --- fin de campagne -------------------------------------------------------------------------
  function renderFin(v: View): HTMLElement {
    const page = el('div', 'cd-screen cd-fin');
    const hero = el('div', 'cd-hero');
    const st = el('p', 'cd-hero-p', `Campagne terminée : ${v.won.length} sommet${v.won.length > 1 ? 's' : ''} gravi${v.won.length > 1 ? 's' : ''} sur ${SCENARIOS.length}.`);
    st.setAttribute('role', 'status');
    hero.append(el('div', 'cd-hero-k', 'CORDÉE'), el('h1', 'cd-hero-t', v.won.length === SCENARIOS.length ? 'Toutes les cimes !' : 'Retour au refuge'), st);
    page.append(el('div', 'cd-flocons'), hero);
    return page;
  }

  // --- rendu -----------------------------------------------------------------------------------
  function lancerVol(vol: Vol, v: View): void {
    const fin = (): void => {
      volants.delete(vol.key);
      const now = stage.querySelector<HTMLElement>(`[data-key="${vol.key}"]`);
      now?.classList.remove('is-volant');
      now?.classList.add('cd-atterrit');
    };
    const cible = stage.querySelector<HTMLElement>(`[data-key="${vol.key}"]`);
    const sr = stage.getBoundingClientRect();
    const s = sr.width / W;
    if (!cible || !s) { fin(); return; }
    const tr = cible.getBoundingClientRect();
    const dx = (tr.left + tr.width / 2 - sr.left) / s - W / 2;
    const dy = (tr.top + tr.height / 2 - sr.top) / s - H / 2;
    const BIG = 160;
    const voile = el('div', 'cd-vol-voile');
    const carte = el('div', 'cd-vol');
    carte.append(bigCard(vol.x.card, BIG));
    const cap = el('div', 'cd-vol-cap');
    const nom = PALIER_NAMES(vol.n)[vol.p] ?? '';
    cap.append(el('div', 'cd-kicker', `P${vol.p + 1} · ${nom.toUpperCase()}`));
    const ligne = el('div', 'cd-vol-qui');
    const pl = vol.x.player;
    if (pl !== null && pl === last?.me) ligne.append('Tu poses une carte');
    else {
      const seat = pl === null ? null : seatOf(v)(pl);
      const who = el('span', '', `${seat ? `${seat.shape} ` : ''}${pl === null ? 'Rocher' : client.nameOf(pl)}`);
      if (seat) who.style.color = seat.color;
      ligne.append(who, ' pose une carte');
    }
    cap.append(ligne, el('div', 'cd-vol-note', vol.note));
    volLayer.append(voile, carte, cap);
    const T = 3200;
    const fly = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${(MC_W / BIG).toFixed(3)}) rotate(${tilt(vol.x.rank)}deg)`;
    const bump = `translate(${dx.toFixed(1)}px, ${(dy - 7).toFixed(1)}px) scale(${((MC_W + 3) / BIG).toFixed(3)}) rotate(${tilt(vol.x.rank)}deg)`;
    voile.animate([{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.6 }, { opacity: 0, offset: 0.85 }, { opacity: 0 }], { duration: T, fill: 'forwards' });
    cap.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none', offset: 0.14 }, { opacity: 1, offset: 0.55 }, { opacity: 0, offset: 0.66 }, { opacity: 0 }], { duration: T, fill: 'forwards' });
    const a = carte.animate([
      { transform: 'scale(.6)', opacity: 0 },
      { transform: 'scale(1.05)', opacity: 1, offset: 0.1 },
      { transform: 'scale(1)', offset: 0.15 },
      { transform: 'scale(1)', offset: 0.6, easing: 'cubic-bezier(.55,0,.25,1)' },
      { transform: fly, offset: 0.92 },
      { transform: bump, offset: 0.96 },
      { transform: fly, opacity: 1 },
    ], { duration: T, fill: 'forwards' });
    a.onfinish = (): void => { voile.remove(); carte.remove(); cap.remove(); fin(); };
  }

  function render(pv: PV): void {
    const v = pv.view;
    const me = pv.me;
    if (v.phase !== 'choix') confirmEnd = false;
    if (v.phase !== 'pose') { selected = null; target = null; faceUp = false; }
    if (v.phase !== 'bivouac') bivSel = null;
    if (v.phase !== 'revelation') { review = false; prevRevealed = -1; flip = null; }
    const key = `${v.scenario ?? ''}`;
    if (key !== round || v.phase === 'choix') {
      round = v.phase === 'choix' ? '' : key;
      seenCards = new Set(v.board.flatMap((pal, p) => pal.map((x) => cardKey(p, x))));
    }
    nouvelles = [];
    if (v.phase === 'pose' || v.phase === 'revelation') {
      const fresh = v.board.flatMap((pal, p) => pal.map((x) => ({ x, p, key: cardKey(p, x) }))).filter((c) => !seenCards.has(c.key));
      for (const c of fresh) seenCards.add(c.key);
      const canFly = !reduced() && typeof Element.prototype.animate === 'function';
      const f0 = fresh[0];
      if (fresh.length === 1 && f0 && canFly) {
        const total = v.placed + Object.values(v.handCounts).reduce((t, k) => t + k, 0);
        volPrevu = { key: f0.key, x: f0.x, p: f0.p, n: v.board.length, note: `${f0.x.faceUp ? 'face visible' : 'face cachée'} · ${v.placed === 1 ? '1re' : `${v.placed}e`} carte sur ${total}` };
        volants.add(f0.key);
      } else nouvelles = fresh.map((c) => c.key);
    }
    const sc = v.scenario ? scenarioById(v.scenario) : undefined;
    // Nouvelle carte retournée : on joue le retournement (suspens puis rotation), puis on passe à la suivante.
    if (v.phase === 'revelation') {
      if (prevRevealed >= 0 && v.revealed > prevRevealed) {
        const seq = revealOrder(v.board);
        const c = seq[v.revealed - 1];
        if (c?.x.card) {
          const ms = reduced() ? 600 : 1900;
          flip = { key: cardKey(c.p, c.x), card: c.x.card, rank: c.x.rank, p: c.p, until: Date.now() + ms };
          clearTimeout(flipTimer);
          flipTimer = setTimeout(rerender, ms + 20);
        }
      }
      prevRevealed = v.revealed;
    }
    const active = document.activeElement as HTMLElement | null;
    const fk = active && stage.contains(active) ? active.dataset?.focus : undefined;
    let page: HTMLElement;
    if (pv.result !== undefined) page = renderFin(v);
    else if (v.phase === 'choix' || !sc) page = renderChoix(v, me);
    else if (v.phase === 'bivouac') page = renderBivouac(v, me, sc);
    else if (v.phase === 'pose') page = renderPose(v, me, pv.active, sc);
    else if (v.evaluation && !review && !(flip && flip.until > Date.now())) page = v.evaluation.win ? renderVictoire(v, me, sc) : renderDefaite(v, me, sc);
    else page = renderRevelation(v, me, sc, order(v), review);
    root.dataset.screen = page.className.replace('cd-screen ', '');
    for (const k of volants) page.querySelector(`[data-key="${k}"]`)?.classList.add('is-volant');
    for (const k of nouvelles) page.querySelector(`[data-key="${k}"]`)?.classList.add('cd-pose-in');
    // La couche du vol reste en place d'un rendu à l'autre : l'animation n'est jamais coupée.
    const cur = stage.firstElementChild;
    if (cur && cur !== volLayer) cur.replaceWith(page);
    else stage.prepend(page);
    if (!volLayer.isConnected) stage.append(volLayer);
    if (volPrevu) { const vp = volPrevu; volPrevu = null; lancerVol(vp, v); }
    if (fk) stage.querySelector<HTMLElement>(`[data-focus="${fk}"]`)?.focus(); // le focus survit au rendu
  }

  // Raccourcis clavier (dans l'iframe du jeu uniquement).
  document.addEventListener('keydown', (e) => {
    if (!last || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    const onControl = !!t && (t.tagName === 'BUTTON' || t.getAttribute?.('role') === 'button');
    const v = last.view;
    if (v.phase === 'pose' && last.result === undefined) {
      const can = last.active.includes(last.me);
      if (!can) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const k = v.hand.length;
        if (!k) return;
        selected = selected === null ? (e.key === 'ArrowRight' ? 0 : k - 1) : (selected + (e.key === 'ArrowRight' ? 1 : k - 1)) % k;
        e.preventDefault();
        rerender();
      } else if (/^[1-6]$/.test(e.key) && Number(e.key) <= v.board.length) {
        target = Number(e.key) - 1;
        rerender();
      } else if ((e.key === 'v' || e.key === 'V') && v.hintsLeft > 0) {
        faceUp = !faceUp;
        rerender();
      } else if (e.key === 'Enter' && !onControl) {
        (stage.querySelector('.cd-pose') as (HTMLElement & { _pose?: () => void }) | null)?._pose?.();
      }
    } else if (v.phase === 'bivouac' && (v.shown[last.me] ?? null) === null) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const k = v.hand.length;
        if (!k) return;
        bivSel = bivSel === null ? 0 : (bivSel + (e.key === 'ArrowRight' ? 1 : k - 1)) % k;
        e.preventDefault();
        rerender();
      } else if (e.key === 'Enter' && !onControl && bivSel !== null) client.act('montrer', { card: bivSel });
    } else if (v.phase === 'revelation' && !v.evaluation && (e.key === ' ' || e.key === 'Enter') && !onControl) {
      e.preventDefault();
      client.act('suivant', {});
    }
  });

  client.onView((pv) => { last = pv; render(pv); });
  client.onError((e) => showError(e.message));
}

const app = typeof document === 'undefined' ? null : document.getElementById('app');
if (app) mount(app, connect<View>());
