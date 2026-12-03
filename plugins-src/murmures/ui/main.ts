// Plain-DOM UI. Not part of the typechecked set (needs DOM lib); covered by main.test.ts.
import '@webgames/sdk/theme.css';
import './style.css';
import { connect, type GameClient } from '@webgames/sdk/client';
import type { Kind, Team, View } from '../src/rules.js';

type PV = Parameters<Parameters<GameClient<View>['onView']>[0]>[0];

const TEAMS: readonly Team[] = ['a', 'b'];
const NAMES: Record<Team, string> = { a: 'Ambre', b: 'Azur' };
const SPOKEN: Record<Kind, string> = { a: 'Ambre', b: 'Azur', neutre: 'neutre', piege: 'piège' };
const KEY_LABEL: Record<Kind, string> = { a: 'à Ambre', b: 'à Azur', neutre: 'neutre', piege: 'piège' };
const SVG_NS = 'http://www.w3.org/2000/svg';
// constant markup only: never interpolate game data into it
const SKULL =
  '<path d="M12 3a7 7 0 0 0-7 7c0 2.4 1.2 4.3 3 5.5V19h8v-3.5c1.8-1.2 3-3.1 3-5.5a7 7 0 0 0-7-7z"/>' +
  '<circle cx="9.5" cy="10.5" r="1.6" fill="currentColor"/><circle cx="14.5" cy="10.5" r="1.6" fill="currentColor"/>' +
  '<path d="M10 19v2M14 19v2"/>';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function skull(cls: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', cls);
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = SKULL;
  return svg;
}

export function mount(root: HTMLElement, client: GameClient<View>): void {
  root.classList.add('mm');

  const banner = el('header', 'mm-teams');
  const clueBox = el('section', 'mm-clue');
  clueBox.setAttribute('aria-label', 'Indice en cours');
  const clueWord = el('span', 'mm-clue-word');
  const clueCount = el('span', 'mm-clue-count');
  const clueLeft = el('p', 'mm-small');
  const clueLine = el('p', 'mm-clue-line');
  clueLine.append(clueWord, clueCount);
  clueBox.append(clueLine, clueLeft);

  const status = el('p', 'mm-status');
  status.setAttribute('role', 'status');

  const grid = el('div', 'mm-grid');
  grid.dataset.grid = '';
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', 'Grille');

  const form = el('form', 'mm-form');
  const input = el('input', 'mm-input');
  input.id = 'mm-word';
  input.autocomplete = 'off';
  input.maxLength = 30;
  const inputLabel = el('label', '', 'Ton indice');
  inputLabel.htmlFor = input.id;
  const select = el('select', 'mm-select');
  select.id = 'mm-count';
  for (let n = 1; n <= 9; n++) select.append(new Option(String(n), String(n)));
  const selectLabel = el('label', '', 'Nombre');
  selectLabel.htmlFor = select.id;
  const sendBtn = el('button', 'wg-btn', "Donner l'indice");
  sendBtn.type = 'button';
  const wordField = el('div', 'mm-field mm-field--word');
  wordField.append(inputLabel, input);
  const countField = el('div', 'mm-field');
  countField.append(selectLabel, select);
  form.append(wordField, countField, sendBtn);
  form.hidden = true;
  // keep the typed text: a rejection arrives through onError
  // the iframe has no allow-forms: submission is blocked, so use click/keydown only
  const send = () => client.act('clue', { word: input.value.trim(), count: Number(select.value) });
  sendBtn.onclick = send;
  input.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      send();
    }
  };
  form.onsubmit = (e) => e.preventDefault();

  const stop = el('button', 'wg-btn wg-btn--ghost', "On s'arrête là");
  stop.type = 'button';
  stop.hidden = true;
  stop.onclick = () => client.act('stop', {});

  const log = el('ul', 'mm-log');
  log.dataset.log = '';
  log.setAttribute('aria-label', 'Journal');

  root.replaceChildren(banner, clueBox, status, grid, form, stop, log);

  client.onView((pv: PV, me) => {
    const v = pv.view;
    const over = pv.result !== undefined;
    const captain = v.captains[v.myTeam] === me;
    const myTurn = !over && v.turn === v.myTeam;
    const canGuess = myTurn && !captain && v.phase === 'devine';
    const canClue = myTurn && captain && v.phase === 'indice';

    banner.replaceChildren(
      ...TEAMS.map((t) => {
        const box = el('section', `mm-team mm-team-${t}`);
        if (!over && v.turn === t) box.classList.add('mm-team--turn');
        box.setAttribute('aria-label', `Équipe ${NAMES[t]}`);
        const head = el('p', 'mm-team-head');
        const left = el('span', 'mm-left', String(v.remaining[t]));
        head.append(left, el('span', 'mm-team-name', NAMES[t]), el('span', 'wg-sr-only', 'mots restants'));
        const members = el('ul', 'mm-members');
        members.append(
          ...v.teams[t].map((p) => {
            const li = el('li', 'mm-member', p === me ? `${client.nameOf(p)} (toi)` : client.nameOf(p));
            if (v.captains[t] === p) li.append(' ', el('span', 'wg-badge mm-badge', 'capitaine'));
            return li;
          }),
        );
        box.append(head, members);
        return box;
      }),
    );

    clueBox.hidden = !v.clue || over;
    if (v.clue) {
      clueWord.textContent = v.clue.word;
      clueCount.textContent = String(v.clue.count);
      clueLeft.textContent = `Encore ${v.guessesLeft} essai${v.guessesLeft > 1 ? 's' : ''}`;
    }

    if (over) {
      const w = pv.result!.winners[0];
      const team = TEAMS.find((t) => w !== undefined && v.teams[t].includes(w));
      status.textContent = team ? `L'équipe ${NAMES[team]} gagne !` : 'Partie terminée';
    } else if (!myTurn) {
      status.textContent = `L'équipe ${NAMES[v.turn]} joue`;
    } else if (v.phase === 'indice') {
      status.textContent = captain ? "À toi de donner l'indice" : 'Ton capitaine réfléchit…';
    } else {
      status.textContent = 'À ton équipe de deviner';
    }

    // full re-render of the grid: keep focus on the same cell
    const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-grid] [data-id]')?.dataset.id;
    grid.replaceChildren(
      ...v.words.map((word, i) => {
        const b = el('button', 'mm-cell');
        b.type = 'button';
        b.dataset.id = String(i);
        b.append(el('span', 'mm-word', word));
        const rev = v.revealed[i] ?? null;
        const key = v.key?.[i];
        if (rev) {
          b.classList.add(`mm-rev-${rev}`);
          b.setAttribute('aria-label', `${word}, révélé : ${SPOKEN[rev]}`);
          if (rev === 'piege') b.append(skull('mm-icon'));
        } else if (key) {
          b.classList.add(`mm-key-${key}`);
          b.append(el('span', 'wg-sr-only', KEY_LABEL[key]));
          b.setAttribute('aria-label', `${word}, ${KEY_LABEL[key]}`);
          if (key === 'piege') b.append(skull('mm-icon mm-icon--small'));
        } else {
          b.setAttribute('aria-label', word);
        }
        const ok = canGuess && !rev;
        b.setAttribute('aria-disabled', String(!ok));
        b.onclick = () => {
          if (ok) client.act('guess', { index: i });
        };
        return b;
      }),
    );
    if (focused) grid.querySelector<HTMLElement>(`[data-id="${focused}"]`)?.focus();

    if (!canClue) input.value = '';
    form.hidden = !canClue;
    // guessesLeft starts at count + 1 and drops on each right guess (a wrong one ends the turn)
    stop.hidden = !(canGuess && v.clue !== null && v.guessesLeft <= v.clue.count);

    log.replaceChildren(...v.log.slice(-5).map((line) => el('li', '', line)));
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
