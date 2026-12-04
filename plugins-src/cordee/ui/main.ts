// Plain-DOM UI. Not part of the typechecked set (needs DOM lib); covered by main.test.ts.
import '@webgames/sdk/theme.css';
import './style.css';
import { connect, type GameClient } from '@webgames/sdk/client';
import type { View } from '../src/rules.ts';
import { constraintLabel, type Card } from '../src/core.ts';
import { MOUNTAINS, SCENARIOS, modLabel, scenarioById } from '../src/scenarios.ts';

type PV = Parameters<Parameters<GameClient<View>['onView']>[0]>[0];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const btn = (text: string, cls = 'wg-btn', onclick?: () => void): HTMLButtonElement => {
  const b = el('button', cls, text);
  b.type = 'button';
  if (onclick) b.onclick = onclick;
  return b;
};
// colour never alone: noir ●, blanc ○
const focusable = (b: HTMLButtonElement, key: string): HTMLButtonElement => { b.dataset.focus = key; return b; };
const cardText = (c: Card): string => `${c.v}${c.c === 'noir' ? '●' : '○'}`;
const cardName = (c: Card): string => `${c.v} ${c.c}`;

export function mount(root: HTMLElement, client: GameClient<View>): void {
  root.classList.add('cd');
  const main = el('main', 'cd-main');
  root.replaceChildren(main);

  let selected: number | null = null; // index in hand
  let faceUp = false;
  let confirmEnd = false;
  let last: PV | null = null;
  let prevPhase = '';
  const seen = new Set<string>(); // cartes déjà retournées à l'écran (animation des nouvelles)

  const rerender = () => { if (last) render(last); };

  function cardEl(c: Card | null, who: string | null, rank: number, mine: boolean, flip: boolean, faceUpCard = false): HTMLElement {
    const li = el('li', 'cd-card');
    if (c === null) {
      li.classList.add('cd-card--down');
      li.append(el('span', 'cd-val', '?'), el('span', 'cd-meta', `#${rank} · ${who ?? ''}`));
    } else {
      li.classList.add(c.c === 'noir' ? 'cd-noir' : 'cd-blanc');
      li.append(el('span', 'cd-val', cardText(c)));
      li.append(el('span', 'cd-meta', who === null ? 'rocher' : `#${rank} · ${who}${mine && !faceUpCard ? ' (cachée)' : ''}`));
      if (flip) li.classList.add('cd-flip');
    }
    return li;
  }

  function renderChoix(v: View): HTMLElement[] {
    const out: HTMLElement[] = [el('h1', 'cd-title', 'Cordée')];
    const grid = el('div', 'cd-mountains');
    for (let m = 1; m <= MOUNTAINS.length; m++) {
      const row = el('section', 'cd-mountain');
      row.append(el('h2', 'cd-mname', `${m}. ${MOUNTAINS[m - 1]}`));
      const levels = el('div', 'cd-levels');
      for (const sc of SCENARIOS.filter((s) => s.mountain === m)) {
        const open = v.unlocked.includes(sc.id);
        const b = btn('', 'wg-btn cd-sc');
        b.dataset.sc = sc.id;
        const retry = sc.id === v.last && !v.lastWin;
        const retryText = sc.mods.some((x) => x.k === 'silence') ? 'Réessayer : sans indice' : `Réessayer : ${v.budget} indice${v.budget > 1 ? 's' : ''}`;
        b.setAttribute('aria-label', `Montagne ${m}, niveau ${sc.level} : ${MOUNTAINS[m - 1]}${v.won.includes(sc.id) ? ', gagné' : ''}${retry ? `, ${retryText}` : ''}`);
        b.setAttribute('aria-disabled', String(!open));
        b.append(el('span', 'cd-lvl', `Niveau ${sc.level}`));
        if (v.won.includes(sc.id)) b.append(el('span', 'wg-badge', 'gagné'));
        if (retry) {
          b.classList.add('cd-current');
          b.append(el('span', 'cd-retry', retryText));
        }
        b.onclick = () => { if (open) client.act('choisir', { scenario: sc.id }); };
        levels.append(b);
      }
      row.append(levels);
      grid.append(row);
    }
    const end = btn(confirmEnd ? 'Confirmer' : 'Terminer la campagne', 'wg-btn wg-btn--ghost', () => {
      if (!confirmEnd) { confirmEnd = true; end.textContent = 'Confirmer'; return; } // en place : le focus reste
      client.act('terminer', {});
    });
    out.push(grid, end);
    return out;
  }

  const handEl = (v: View, can: boolean, onPick: (i: number) => void): HTMLElement => {
    const ul = el('ul', 'cd-hand');
    ul.dataset.hand = '';
    ul.setAttribute('aria-label', 'Votre main');
    v.hand.forEach((c, i) => {
      const li = el('li');
      const b = btn(cardText(c), `wg-btn cd-hcard ${c.c === 'noir' ? 'cd-noir' : 'cd-blanc'}`, () => { if (can) onPick(i); });
      b.setAttribute('aria-label', cardName(c));
      b.setAttribute('aria-pressed', String(selected === i));
      b.disabled = !can;
      b.dataset.focus = `h${i}`;
      li.append(b);
      ul.append(li);
    });
    return ul;
  };

  function header(v: View): HTMLElement[] {
    const sc = v.scenario ? scenarioById(v.scenario) : undefined;
    if (!sc) return [];
    const h = el('header', 'cd-head');
    h.append(el('h1', 'cd-title', `${MOUNTAINS[sc.mountain - 1]} — niveau ${sc.level}`));
    if (sc.mods.length) {
      const ul = el('ul', 'cd-mods');
      ul.append(...sc.mods.map((m) => el('li', 'wg-badge', modLabel(m))));
      h.append(ul);
    }
    return [h];
  }

  const shownEl = (v: View): HTMLElement => {
    const shown = el('ul', 'cd-shown');
    shown.append(...Object.entries(v.shown).map(([p, c]) => {
      const li = el('li', 'cd-card', `${client.nameOf(p)} : `);
      li.append(el('span', 'cd-val', c ? cardText(c) : '…'));
      return li;
    }));
    return shown;
  };

  function renderBivouac(v: View, me: string): HTMLElement[] {
    const mine = v.shown[me] ?? null;
    const out = header(v);
    const status = el('p', 'cd-status', mine ? 'En attente des autres joueurs' : 'Choisissez la carte à montrer aux autres');
    status.setAttribute('role', 'status');
    out.push(status, shownEl(v), handEl(v, mine === null, (i) => client.act('montrer', { card: i })));
    return out;
  }

  function boardEl(v: View, me: string, can: boolean, revel: boolean): HTMLElement {
    const board = el('div', 'cd-board');
    for (let p = v.board.length - 1; p >= 0; p--) { // P1 en bas
      const sec = el('section', 'cd-palier');
      sec.dataset.palier = String(p);
      const head = el('div', 'cd-phead');
      head.append(el('h2', 'cd-pname', `P${p + 1}`));
      const cons = v.constraints[p];
      const ul = el('ul', 'cd-constraints');
      if (cons === null || cons === undefined) ul.textContent = '?';
      else ul.append(...cons.map((c) => el('li', '', constraintLabel(c))));
      head.append(ul);
      sec.append(head);
      const cards = el('ul', 'cd-cards');
      cards.append(...(v.board[p] ?? []).map((x) => {
        const key = `${p}:${x.rank}:${x.player}`;
        const flip = revel && x.card !== null && !seen.has(key);
        if (revel && x.card !== null) seen.add(key);
        return cardEl(x.card, x.player === null ? null : client.nameOf(x.player), x.rank, x.player === me && x.card !== null, flip, x.faceUp);
      }));
      sec.append(cards);
      if (!revel) {
        const drop = btn(`Poser sur P${p + 1}`, 'wg-btn wg-btn--ghost cd-drop', () => {
          if (!can || selected === null) return;
          client.act('poser', { card: selected, palier: p, faceUp });
          selected = null;
          faceUp = false;
        });
        drop.disabled = !can || selected === null;
        drop.dataset.focus = `d${p}`;
        sec.append(drop);
      }
      board.append(sec);
    }
    return board;
  }

  function renderPose(v: View, me: string, active: string[]): HTMLElement[] {
    const can = active.includes(me);
    const out = header(v);
    const status = el('p', 'cd-status', v.turn === null ? 'Premier joueur libre' : v.turn === me ? 'À toi de jouer' : `À ${client.nameOf(v.turn)} de jouer`);
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    out.push(status);
    if (Object.values(v.shown).some((c) => c !== null)) out.push(shownEl(v));
    out.push(boardEl(v, me, can, false));
    const hint = el('label', 'cd-hint');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = faceUp;
    box.disabled = !can || v.hintsLeft <= 0;
    box.dataset.focus = 'hint';
    box.onchange = () => { faceUp = box.checked; };
    hint.append(box, ` face visible (indice) — ${v.hintsLeft} restant${v.hintsLeft > 1 ? 's' : ''}`);
    out.push(hint, handEl(v, can, (i) => { selected = i; rerender(); }));
    return out;
  }

  function renderRevelation(v: View, me: string): HTMLElement[] {
    const out = header(v);
    const status = el('p', 'cd-status', v.evaluation ? '' : 'Révélation en cours');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    out.push(status, boardEl(v, me, false, true));
    if (v.evaluation) {
      const ev = v.evaluation;
      status.textContent = ev.win ? 'Sommet atteint !' : 'La cordée a chuté';
      status.classList.add(ev.win ? 'cd-win' : 'cd-lose');
      if (ev.failures.length) {
        const ul = el('ul', 'cd-failures');
        ul.append(...ev.failures.map((f) => el('li', '', f.label)));
        out.push(ul);
      }
      out.push(focusable(btn('Continuer', 'wg-btn', () => client.act('continuer', {})), 'next'));
    } else {
      out.push(focusable(btn('Suivant', 'wg-btn', () => client.act('suivant', {})), 'next'));
    }
    return out;
  }

  function render(pv: PV): void {
    const v = pv.view;
    if (v.phase !== 'choix') confirmEnd = false;
    if (v.phase !== 'revelation') seen.clear();
    else if (prevPhase !== 'revelation') v.board.forEach((pal, p) => pal.forEach((x) => { if (x.card) seen.add(`${p}:${x.rank}:${x.player}`); })); // déjà ouvertes : pas d'animation
    prevPhase = v.phase;
    if (v.hintsLeft <= 0) faceUp = false;
    if (v.phase !== 'pose') { selected = null; faceUp = false; }
    if (selected !== null && selected >= v.hand.length) selected = null;
    if (pv.result !== undefined) {
      const over = el('p', 'cd-status', `Campagne terminée : ${v.won.length} scénario${v.won.length > 1 ? 's' : ''} gagné${v.won.length > 1 ? 's' : ''}`);
      over.setAttribute('role', 'status');
      main.replaceChildren(el('h1', 'cd-title', 'Cordée'), over);
      return;
    }
    const me = pv.me;
    const nodes =
      v.phase === 'choix' ? renderChoix(v)
      : v.phase === 'bivouac' ? renderBivouac(v, me)
      : v.phase === 'pose' ? renderPose(v, me, pv.active)
      : renderRevelation(v, me);
    const key = (document.activeElement as HTMLElement | null)?.dataset?.focus;
    main.replaceChildren(...nodes);
    if (key) main.querySelector<HTMLElement>(`[data-focus="${key}"]`)?.focus(); // le focus survit au rendu
  }

  client.onView((pv) => { last = pv; render(pv); });

  client.onError((e) => {
    const t = el('div', 'wg-toast', e.message);
    t.setAttribute('role', 'alert');
    root.append(t);
    setTimeout(() => t.remove(), 3000);
  });
}

const app = typeof document === 'undefined' ? null : document.getElementById('app');
if (app) mount(app, connect<View>());
