// Interface « Zénith » : transcription du canevas de direction artistique (écran 1366×768, mis à l'échelle de la fenêtre).
// Hors du lot typé (DOM) ; couvert par main.test.ts.
import '@webgames/sdk/theme.css';
import './style.css';
import { connect, type GameClient } from '@webgames/sdk/client';
import { CARDS, type Face, type Kind } from '../src/core.ts';
import type { View } from '../src/rules.ts';
import { ballon, carte, de, el } from './art.ts';

type PV = Parameters<Parameters<GameClient<View>['onView']>[0]>[0];
const W = 1366;
const H = 768;
const ORDRE: Face[] = ['soleil', 'courrier', 'corde', 'nuage'];
const DIR_CARTES: Kind[] = ['alize', 'tourbillon'];
const CIBLE_CARTES: Kind[] = ['calme', 'troc', 'abordage', 'bourrasque', 'grappin'];
const plural = (n: number, w: string): string => `${n} ${w}${n > 1 ? 's' : ''}`;

function btn(text: string, cls: string, onclick?: () => void): HTMLButtonElement {
  const b = el('button', cls, text);
  b.type = 'button';
  if (onclick) b.onclick = onclick;
  return b;
}

export function mount(root: HTMLElement, client: GameClient<View>): void {
  root.classList.add('zn');
  const stage = el('div', 'zn-stage');
  root.replaceChildren(stage);
  const fit = (): void => {
    const w = root.clientWidth || window.innerWidth || W;
    const h = root.clientHeight || window.innerHeight || H;
    stage.style.setProperty('--s', String(Math.min(w / W, h / H)));
  };
  fit();
  if (typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(root);
  window.addEventListener('resize', fit);

  let last: PV | null = null;
  let armed: Kind | null = null; // carte à cible choisie : le prochain clic sur un ballon adverse la joue (Task 4 : panneaux dédiés)
  let error = '';
  let errTimer: ReturnType<typeof setTimeout> | undefined;
  const rerender = (): void => { if (last) render(last); };

  /** « @{id} » → pseudo ; toujours affiché par textContent. */
  const say = (s: string): string => s.replace(/@\{([^}]*)\}/g, (_, id: string) => client.nameOf(id));

  function showError(msg: string): void {
    error = say(msg);
    clearTimeout(errTimer);
    errTimer = setTimeout(() => { error = ''; rerender(); }, 4000);
    rerender();
  }

  const seatBalloon = (v: View, p: string, big: boolean): HTMLElement => {
    const w = el('div', 'zn-me-ballon');
    w.append(ballon(v.seats.indexOf(p), big ? 110 : 74));
    return w;
  };

  function renderOpponent(v: View, p: string, i: number, n: number, canGive: boolean, canTarget: boolean): HTMLButtonElement {
    const x = n > 1 ? (2 * i) / (n - 1) - 1 : 0;
    const b = btn('', 'zn-adv', () => {
      if (canTarget && armed) { const card = armed; armed = null; client.act('jouer', { card, target: p }); }
      else if (canGive) client.act('donner', { to: p });
    });
    b.dataset.ballon = p;
    b.disabled = !(canGive || canTarget);
    b.style.marginTop = `${Math.round(40 * (1 - x * x))}px`;
    if (canGive || canTarget) b.classList.add('zn-adv--cible');
    if (v.turn === p) b.classList.add('zn-adv--actif');
    const calme = v.calme[p] ?? 0;
    b.append(
      ballon(v.seats.indexOf(p), 74),
      el('b', 'zn-nom', client.nameOf(p)),
      el('span', 'zn-compte', `${plural(v.dice[p] ?? 0, 'sac')} · ${plural(v.cards[p] ?? 0, 'carte')}`),
    );
    if (canGive) b.append(el('span', 'zn-etiq zn-etiq--feu', 'Recevra ce sac'));
    else if (calme > 0) b.append(el('span', 'zn-etiq', `Calme plat ×${calme}`));
    else if ((v.dice[p] ?? 9) === 1) b.append(el('span', 'zn-etiq zn-etiq--ok', 'Presque au zénith'));
    return b;
  }

  function steps(v: View): HTMLElement {
    const lancer = v.step === 'lancer';
    const mail = v.faces.filter((f) => f === 'courrier').length;
    const rows: [string, 'fait' | 'cours' | 'att'][] = [
      [lancer ? 'Lancer' : '✓ Lancer', lancer ? 'cours' : 'fait'],
      [lancer ? 'Piocher' : mail ? `✓ Piocher ${mail}` : '✓ Piocher', lancer ? 'att' : 'fait'],
      [v.step === 'donner' ? `Donner ${plural(v.toGive, 'sac')}` : lancer ? 'Donner' : '✓ Donner', v.step === 'donner' ? 'cours' : lancer ? 'att' : 'fait'],
      ['Jouer une carte', v.step === 'jouer' ? 'cours' : 'att'],
    ];
    const l = el('div', 'zn-etapes');
    for (const [t, s] of rows) l.append(el('span', `zn-etape zn-etape--${s}`, t));
    return l;
  }

  function renderPlateau(v: View, mine: boolean): HTMLElement {
    const box = el('div', 'zn-plateau');
    const head = el('div', 'zn-plateau-tete');
    head.append(el('span', 'zn-plateau-titre', v.winner ? `${client.nameOf(v.winner)} touche le zénith` : mine ? `À toi, ${client.nameOf(v.me)}` : `Tour de ${client.nameOf(v.turn)}`));
    if (!v.winner && v.step === 'jouer') head.append(el('span', 'zn-budget', plural(v.suns, 'Soleil') + ' pour jouer une carte'));
    const des = el('div', 'zn-des');
    const tri = ORDRE.flatMap((f) => v.faces.filter((x) => x === f));
    let aDonner = v.step === 'donner' ? v.toGive : 0;
    for (const f of tri) {
      const d = de(f, 66);
      if (f === 'corde' && aDonner > 0) { aDonner--; d.classList.add('zn-de--donner'); }
      if (f === 'courrier') d.append(el('span', 'zn-de-plus', '+1'));
      des.append(d);
    }
    box.append(head, des, steps(v));
    const hint = el('div', 'zn-conseil');
    hint.textContent = v.winner ? 'La partie est terminée.'
      : v.pending ? 'Un choix est en cours chez les joueurs concernés.'
        : !mine ? `Au tour de ${client.nameOf(v.turn)}.`
          : v.step === 'lancer' ? `Lance tes ${plural(v.dice[v.me] ?? 0, 'dé')}.`
            : v.step === 'donner' ? 'Clique sur le ballon qui reçoit ce sac. Tu peux répartir tes Cordes entre plusieurs ballons.'
              : armed ? `${CARDS[armed].name} : clique sur le ballon visé.`
                : 'Joue une carte ou termine ton tour.';
    box.append(hint);
    if (mine && !v.pending && v.step === 'jouer' && armed && DIR_CARTES.includes(armed)) {
      const dirs = el('div', 'zn-row');
      for (const dir of ['gauche', 'droite'] as const) {
        dirs.append(btn(`Vers la ${dir}`, 'zn-btn zn-btn--petit', () => { const card = armed!; armed = null; client.act('jouer', { card, dir }); }));
      }
      box.append(dirs);
    }
    return box;
  }

  function renderMain(v: View, canPlay: boolean): HTMLElement {
    const main = el('div', 'zn-main');
    // La main tient entre x=260 et x=1030 : au-delà de 5 cartes, elles se chevauchent (marge négative calculée).
    const n = v.hand.length;
    const pas = n <= 5 ? 142 : Math.floor((770 - 128) / (n - 1));
    for (const k of v.hand) {
      const c = CARDS[k];
      const cher = c.cost > v.suns || (k === 'larguer' && v.corde2);
      const b = btn('', `zn-carte-btn${cher ? ' zn-carte-btn--cher' : ''}`, () => {
        const grappinSansCible = k === 'grappin' && v.seats.every((p) => p === v.me || (v.cards[p] ?? 0) === 0);
        if (!grappinSansCible && (CIBLE_CARTES.includes(k) || DIR_CARTES.includes(k))) { armed = k; rerender(); }
        else client.act('jouer', { card: k });
      });
      b.dataset.carte = k;
      if (main.children.length > 0) b.style.marginLeft = `${pas - 128 - 14}px`; // le gap de 14px est déjà compté
      b.setAttribute('aria-label', `${c.name}, ${c.cost} Soleil${c.cost > 1 ? 's' : ''} : ${c.text}`);
      b.disabled = !canPlay || cher;
      b.dataset.focus = `carte-${k}`;
      b.append(carte(k, 128));
      main.append(b);
    }
    return main;
  }

  function render(pv: PV): void {
    const v = pv.view;
    const mine = v.turn === v.me && !v.winner;
    const canPlay = mine && !v.pending && v.step === 'jouer';
    if (!canPlay) armed = null;
    const active = document.activeElement as HTMLElement | null;
    const fk = active && stage.contains(active) ? active.dataset?.focus : undefined;

    const page = el('div', 'zn-ecran');
    const bar = el('div', 'zn-bar');
    bar.append(
      el('span', 'zn-logo', 'Zénith'),
      el('span', 'zn-sens', v.dir === 1 ? 'Sens horaire' : 'Sens antihoraire'),
      el('span', 'zn-pioche', `Pioche ${v.drawCount} · Défausse ${v.discardCount}`),
    );

    const canGive = mine && !v.pending && v.step === 'donner' && v.toGive > 0;
    const targeting = canPlay && armed !== null && CIBLE_CARTES.includes(armed);
    const others = v.seats.filter((p) => p !== v.me);
    const arc = el('div', 'zn-arc');
    others.forEach((p, i) => arc.append(renderOpponent(v, p, i, others.length, canGive, targeting)));

    const moi = el('div', 'zn-moi');
    moi.append(
      seatBalloon(v, v.me, true),
      el('b', 'zn-nom zn-nom--moi', `${client.nameOf(v.me)} (toi)`),
      el('span', 'zn-compte', `${plural(v.dice[v.me] ?? 0, 'sac')} · ${plural(v.cards[v.me] ?? 0, 'carte')}`),
    );
    if ((v.calme[v.me] ?? 0) > 0) moi.append(el('span', 'zn-etiq', `Calme plat ×${v.calme[v.me]}`));

    const journal = el('div', 'zn-journal');
    const lignes = el('div', 'zn-lignes');
    lignes.setAttribute('aria-live', 'polite');
    lignes.setAttribute('role', 'log');
    for (const l of [...v.log].reverse()) lignes.append(el('span', '', say(l)));
    const bas = el('div', 'zn-bas');
    let action: HTMLButtonElement;
    let note = '';
    if (v.step === 'lancer' && !v.winner) {
      action = btn('Lancer', 'zn-btn', () => client.act('lancer', {}));
      action.disabled = !mine || !!v.pending;
    } else {
      action = btn('Terminer le tour', 'zn-btn', () => client.act('terminer', {}));
      action.disabled = !canPlay;
      if (mine && v.step === 'donner') note = v.toGive > 1 ? `Donne d’abord tes ${v.toGive} sacs.` : 'Donne d’abord ton sac.';
    }
    action.dataset.focus = 'action';
    bas.append(action);
    if (note) bas.append(el('span', 'zn-note', note));
    journal.append(el('b', 'zn-journal-titre', 'Carnet de bord'), lignes, bas);

    page.append(bar, arc, renderPlateau(v, mine), moi, renderMain(v, canPlay), journal);
    if (error) {
      const a = el('div', 'wg-toast zn-toast', error);
      a.setAttribute('role', 'alert');
      page.append(a);
    }
    stage.replaceChildren(page);
    if (fk) stage.querySelector<HTMLElement>(`[data-focus="${fk}"]`)?.focus();
  }

  client.onView((pv) => { last = pv; render(pv); });
  client.onError((e) => showError(e.message));
}

const app = typeof document === 'undefined' ? null : document.getElementById('app');
if (app) mount(app, connect<View>());
