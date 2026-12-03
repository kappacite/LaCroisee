// Plain-DOM UI. Not part of the typechecked set (needs DOM lib); covered by main.test.ts.
import '@webgames/sdk/theme.css';
import './style.css';
import { connect, type GameClient } from '@webgames/sdk/client';
import { canPlay, COLORS, type Card, type Value } from '../src/cards.js';
import type { View } from '../src/rules.js';

type PV = Parameters<Parameters<GameClient<View>['onView']>[0]>[0];

const VALUES: readonly Value[] = [
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'passe', 'demi-tour', '+2', 'joker', 'joker+4',
];
const SPOKEN: Partial<Record<Value, string>> = {
  passe: 'Passe', 'demi-tour': 'Demi-tour', '+2': 'Plus deux', joker: 'Joker', 'joker+4': 'Joker plus quatre',
};
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const SVG_NS = 'http://www.w3.org/2000/svg';
// constant markup only: never interpolate game data into these
const ICONS: Partial<Record<Value, string>> = {
  passe: '<circle cx="12" cy="12" r="8"/><path d="M6.5 17.5l11-11"/>',
  'demi-tour': '<path d="M4 9h13l-3-3M20 15H7l3 3"/>',
};

const label = (c: Card) => (c.color ? `${SPOKEN[c.value] ?? c.value} ${c.color}` : SPOKEN[c.value]!);
const rank = (c: Card) => (c.color ? COLORS.indexOf(c.color) : COLORS.length) * 100 + VALUES.indexOf(c.value);

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function icon(body: string, cls: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', cls);
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = body;
  return svg;
}

/** Card face; `tag` is button for the hand, div for the discard. */
function cardEl(c: Card, tag: 'button' | 'div'): HTMLElement {
  const e = el(tag, `rc-card ${c.color ? `rc-c-${c.color}` : 'rc-joker'}`);
  e.setAttribute('aria-label', label(c));
  e.dataset.id = String(c.id);
  if (c.color === null) {
    e.append(el('span', 'rc-quarters'));
    if (c.value === 'joker+4') e.append(el('span', 'rc-value rc-value--small', '+4'));
  } else {
    const svg = ICONS[c.value];
    e.append(svg ? icon(svg, 'rc-icon') : el('span', 'rc-value', c.value));
  }
  if (tag === 'div') e.setAttribute('role', 'img');
  else (e as HTMLButtonElement).type = 'button';
  return e;
}

export function mount(root: HTMLElement, client: GameClient<View>): void {
  root.classList.add('rc');
  const opps = el('ul', 'rc-opps');
  opps.setAttribute('aria-label', 'Adversaires');

  const draw = el('button', 'rc-card rc-back');
  draw.type = 'button';
  draw.setAttribute('aria-label', 'Piocher');
  draw.append(el('span', 'rc-back-text', 'Piocher'));
  const drawCount = el('span', 'rc-small');
  const pile = el('div', 'rc-pile');
  pile.append(draw, drawCount);
  const discard = el('div', 'rc-discard');
  const dot = el('span', 'rc-dot');
  const colorText = el('span');
  const colorBox = el('p', 'rc-color');
  colorBox.append(dot, colorText);
  const arrow = icon('<path d="M3 12h16M13 6l6 6-6 6"/>', 'rc-arrow');
  arrow.setAttribute('aria-hidden', 'false');
  arrow.setAttribute('role', 'img');
  const center = el('section', 'rc-center');
  center.setAttribute('aria-label', 'Table');
  const info = el('div', 'rc-info');
  info.append(colorBox, arrow);
  center.append(pile, discard, info);

  const status = el('p', 'rc-status');
  status.setAttribute('role', 'status');
  const scores = el('table', 'rc-scores');
  scores.hidden = true;

  const hand = el('div', 'rc-hand');
  hand.dataset.hand = '';
  hand.setAttribute('role', 'group');
  hand.setAttribute('aria-label', 'Ta main');
  const pass = el('button', 'wg-btn', 'Passer');
  pass.type = 'button';
  pass.hidden = true;
  pass.onclick = () => client.act('pass', {});
  draw.onclick = () => {
    if (draw.getAttribute('aria-disabled') !== 'true') client.act('draw', {});
  };

  const dialog = el('dialog', 'rc-dialog wg-card');
  dialog.setAttribute('aria-labelledby', 'rc-dialog-title');
  const title = el('h2', '', 'Choisis une couleur');
  title.id = 'rc-dialog-title';
  const choices = el('div', 'rc-choices');
  let pending: number | null = null;
  const close = () => {
    pending = null;
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  };
  for (const color of COLORS) {
    const b = el('button', `wg-btn rc-c-${color}`, cap(color));
    b.type = 'button';
    b.onclick = () => {
      if (pending !== null) client.act('play', { card: pending, color });
      close();
    };
    choices.append(b);
  }
  const cancel = el('button', 'wg-btn wg-btn--ghost', 'Annuler');
  cancel.type = 'button';
  cancel.onclick = close;
  dialog.append(title, choices, cancel);
  const askColor = (id: number) => {
    pending = id;
    // jsdom lacks showModal
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  };

  root.replaceChildren(opps, center, status, scores, hand, pass, dialog);

  let lastTop: number | null = null;
  client.onView((pv: PV, me) => {
    const v = pv.view;
    const over = pv.result !== undefined;
    const myTurn = !over && pv.active.includes(me);

    opps.replaceChildren(
      ...Object.keys(v.counts)
        .filter((p) => p !== me)
        .sort((a, b) => Number(a) - Number(b))
        .map((p) => {
          const li = el('li', 'rc-opp');
          const name = client.nameOf(p);
          const avatar = el('span', `rc-avatar rc-seat-${(Number(p) % 4) + 1}`, name.slice(0, 1).toUpperCase());
          avatar.setAttribute('aria-hidden', 'true');
          if (pv.active.includes(p)) {
            avatar.classList.add('rc-avatar--active');
            li.setAttribute('aria-current', 'true');
          }
          const n = v.counts[p] ?? 0;
          li.append(avatar, el('span', 'rc-name', name), el('span', 'rc-small', `${n} carte${n > 1 ? 's' : ''}`));
          return li;
        }),
    );

    const canDraw = myTurn && v.phase === 'play';
    draw.setAttribute('aria-disabled', String(!canDraw));
    drawCount.textContent = `${v.drawCount} carte${v.drawCount > 1 ? 's' : ''}`;

    const top = cardEl(v.top, 'div');
    if (lastTop !== null && lastTop !== v.top.id) top.classList.add('rc-pop');
    lastTop = v.top.id;
    discard.replaceChildren(top);

    dot.className = `rc-dot rc-c-${v.color}`;
    colorText.textContent = `Couleur : ${v.color}`;
    arrow.classList.toggle('rc-arrow--reverse', v.direction === -1);
    arrow.setAttribute('aria-label', v.direction === 1 ? 'Sens : horaire' : 'Sens : inverse');

    if (over) {
      const w = pv.result!.winners;
      status.textContent = w.includes(me) ? 'Tu as gagné' : w.length ? `Victoire de ${client.nameOf(w[0]!)}` : 'Partie terminée';
    } else if (myTurn) {
      status.textContent = v.phase === 'drawn' ? 'Tu as pioché : joue-la ou passe' : 'À toi de jouer';
    } else {
      status.textContent = pv.active[0] !== undefined ? `Au tour de ${client.nameOf(pv.active[0])}` : '';
    }

    const pts = pv.result?.scores;
    scores.hidden = !pts;
    if (pts) {
      const head = el('tr');
      head.append(el('th', '', 'Joueur'), el('th', '', 'Points restants'));
      scores.replaceChildren(
        el('caption', '', 'Scores'),
        head,
        ...Object.entries(pts)
          .sort(([, a], [, b]) => a - b)
          .map(([p, n]) => {
            const tr = el('tr');
            tr.append(el('td', '', p === me ? `${client.nameOf(p)} (toi)` : client.nameOf(p)), el('td', '', String(n)));
            return tr;
          }),
      );
    }

    // full re-render of the hand: keep focus on the same card if it survives
    const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-hand] [data-id]')?.dataset.id;
    hand.replaceChildren(
      ...[...v.hand].sort((a, b) => rank(a) - rank(b)).map((c) => {
        const b = cardEl(c, 'button');
        const ok = myTurn && (v.phase === 'play' || c.id === v.drawnId) && canPlay(c, v.top, v.color);
        b.setAttribute('aria-disabled', String(!ok));
        b.onclick = () => {
          if (!ok) return;
          if (c.color === null) askColor(c.id);
          else client.act('play', { card: c.id });
        };
        return b;
      }),
    );
    if (focused) hand.querySelector<HTMLElement>(`[data-id="${focused}"]`)?.focus();

    pass.hidden = !(myTurn && v.phase === 'drawn');
    if (!myTurn && dialog.hasAttribute('open')) close();
  });

  client.onError((e) => {
    const t = el('div', 'wg-toast', e.message);
    t.setAttribute('role', 'alert');
    root.append(t);
    setTimeout(() => t.remove(), 3000);
  });
}

const app = typeof document === 'undefined' ? null : document.getElementById('app');
if (app) mount(app, connect<View>());
