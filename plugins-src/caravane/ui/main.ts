// Starter UI. Not part of the typechecked set (needs DOM lib).
import '@webgames/sdk/theme.css';
import { connect, type GameClient } from '@webgames/sdk/client';
import type { View } from '../src/rules.js';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text; // textContent only: never innerHTML with game data
  return e;
}

export function mount(root: HTMLElement, client: GameClient<View>): void {
  const title = el('h1');
  title.textContent = "Caravane";
  const status = el('p');
  status.setAttribute('aria-live', 'polite');
  const scores = el('ul');
  const play = el('button', 'wg-btn', 'Marquer un point');
  play.type = 'button';
  play.addEventListener('click', () => client.act('score'));
  root.replaceChildren(title, status, scores, play);

  client.onView((pv, me) => {
    const over = pv.result !== undefined;
    const myTurn = !over && pv.active.includes(me);
    status.textContent = over
      ? pv.result!.winners.includes(me) ? 'Tu as gagné' : `Victoire de ${client.nameOf(pv.result!.winners[0]!)}`
      : myTurn ? 'À toi de jouer' : `Au tour de ${client.nameOf(pv.active[0]!)}`;
    scores.replaceChildren(
      ...Object.entries(pv.view.scores).map(([p, n]) => el('li', '', `${client.nameOf(p)} : ${n}`)),
    );
    play.disabled = !myTurn;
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
