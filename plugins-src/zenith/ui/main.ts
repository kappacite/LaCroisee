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
  let armed: Kind | null = null; // carte à cible/sens en cours de jeu (panneau « Jouer X ? »)
  let chosen: string | null = null; // ballon visé (carte à cible) ou adversaire pioché à l'aveugle
  let sel: number[] = []; // indices de ma main gardés (Bourrasque, Tempête)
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

  /** Mêmes conditions que `check` côté règles ; renvoie la raison du refus, ou '' si le ballon est une cible valide. */
  const whyNot = (v: View, card: Kind | null, p: string): string => {
    const n = v.cards[p] ?? 0;
    if (card === 'bourrasque') return n >= 2 ? '' : 'Pas assez de cartes';
    return !card || card === 'grappin' ? (n >= 1 ? '' : 'Aucune carte') : '';
  };

  type Mode = 'donner' | 'jouer' | 'aveugle' | null;
  function renderOpponent(v: View, p: string, i: number, n: number, mode: Mode): HTMLButtonElement {
    const x = n > 1 ? (2 * i) / (n - 1) - 1 : 0;
    const canGive = mode === 'donner';
    const raison = mode === 'jouer' || mode === 'aveugle' ? whyNot(v, mode === 'jouer' ? armed : null, p) : '';
    const canTarget = (mode === 'jouer' || mode === 'aveugle') && !raison;
    const b = btn('', 'zn-adv', () => {
      if (canTarget) { chosen = p; rerender(); }
      else if (canGive) client.act('donner', { to: p });
    });
    b.dataset.ballon = p;
    b.dataset.focus = `ballon-${p}`;
    b.disabled = !(canGive || canTarget);
    b.style.marginTop = `${Math.round(40 * (1 - x * x))}px`;
    if (canGive || canTarget) b.classList.add('zn-adv--cible');
    if (raison) b.classList.add('zn-adv--non');
    if (chosen === p && canTarget) b.classList.add('zn-adv--choisi');
    if (v.turn === p) b.classList.add('zn-adv--actif');
    const calme = v.calme[p] ?? 0;
    b.append(
      ballon(v.seats.indexOf(p), 74),
      el('b', 'zn-nom', client.nameOf(p)),
      el('span', 'zn-compte', `${plural(v.dice[p] ?? 0, 'sac')} · ${plural(v.cards[p] ?? 0, 'carte')}`),
    );
    if (canGive) b.append(el('span', 'zn-etiq zn-etiq--feu', 'Recevra ce sac'));
    else if (raison) b.append(el('span', 'zn-etiq', raison));
    else if (chosen === p && canTarget) b.append(el('span', 'zn-etiq zn-etiq--feu', 'Cible choisie'));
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
            : v.step === 'donner' ? 'Clique sur le ballon qui reçoit ce sac.'
              : 'Joue une carte ou termine ton tour.';
    box.append(hint);
    return box;
  }

  const panneau = (titre: string): HTMLElement => { const d = el('div', 'zn-plateau zn-panneau'); d.append(el('span', 'zn-plateau-titre', titre)); return d; };
  const cancel = (): HTMLButtonElement => btn('Annuler', 'zn-btn zn-btn--petit zn-btn--clair', () => { armed = null; chosen = null; rerender(); });

  function carteJouer(v: View, card: Kind): HTMLElement {
    const c = CARDS[card];
    const d = panneau(`Jouer ${c.name} ?`);
    d.setAttribute('role', 'group');
    d.setAttribute('aria-label', `Jouer ${c.name} ?`);
    d.append(el('span', 'zn-budget', `Coût ${plural(c.cost, 'Soleil')} · tu en as ${v.suns}`), el('span', 'zn-conseil', c.text));
    const row = el('div', 'zn-row');
    if (DIR_CARTES.includes(card)) {
      d.append(el('span', 'zn-conseil', 'Choisis le sens.'));
      for (const dir of ['gauche', 'droite'] as const) {
        const b = btn(`Vers la ${dir}`, 'zn-btn zn-btn--petit', () => { armed = null; client.act('jouer', { card, dir }); });
        b.dataset.focus = `dir-${dir}`;
        row.append(b);
      }
    } else {
      d.append(el('span', 'zn-conseil', card === 'bourrasque'
        ? 'Choisis le ballon visé. Seuls les ballons qui tiennent au moins 2 cartes peuvent être choisis.' : 'Choisis le ballon visé.'));
      const go = btn(chosen ? `Jouer sur ${client.nameOf(chosen)}` : 'Jouer', 'zn-btn zn-btn--petit', () => {
        const target = chosen; armed = null; chosen = null; client.act('jouer', { card, target });
      });
      go.disabled = !chosen;
      go.dataset.focus = 'jouer-cible';
      row.append(go);
    }
    row.append(cancel());
    if (chosen && card === 'bourrasque') d.append(el('span', 'zn-conseil', `Cible : ${client.nameOf(chosen)} · choisira la carte gardée.`));
    d.append(row);
    return d;
  }

  function choixVictime(v: View, k: 'bourrasque' | 'tempete'): HTMLElement {
    const need = k === 'bourrasque' ? 1 : 2;
    const d = panneau(k === 'bourrasque' ? 'Bourrasque ! Garde une seule carte' : 'Tempête ! Garde 2 cartes');
    d.append(el('span', 'zn-conseil', 'Les autres cartes de ta main seront défaussées.'));
    const row = el('div', 'zn-row zn-choix');
    v.hand.forEach((c, i) => {
      const on = sel.includes(i);
      const b = btn('', `zn-carte-btn${on ? ' zn-carte-btn--choisie' : ''}`, () => {
        sel = on ? sel.filter((x) => x !== i) : sel.length < need ? [...sel, i] : [...sel.slice(1), i];
        rerender();
      });
      b.dataset.choix = String(i);
      b.dataset.focus = `choix-${i}`;
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-label', `${CARDS[c].name}${on ? ' (gardée)' : ''}`);
      b.append(carte(c, 84));
      row.append(b);
    });
    const ok = btn(sel.length === need ? `Garder ${sel.map((i) => CARDS[v.hand[i]!].name).join(' et ')}` : `Garder ${plural(need, 'carte')}`, 'zn-btn zn-btn--petit', () => {
      const cards = sel.map((i) => v.hand[i]!); sel = []; client.act('garder', { cards });
    });
    ok.disabled = sel.length !== need;
    ok.dataset.focus = 'garder';
    d.append(row, ok);
    return d;
  }

  function aveugle(v: View): HTMLElement {
    const d = panneau('Pioche à l’aveugle');
    if (!chosen) { d.append(el('span', 'zn-conseil', 'Pioche et défausse sont vides : choisis un adversaire qui a des cartes.')); return d; }
    const from = chosen;
    d.append(el('span', 'zn-conseil', `Choisis une carte de ${client.nameOf(from)}.`));
    const row = el('div', 'zn-row zn-choix');
    for (let i = 0; i < (v.cards[from] ?? 0); i++) {
      const b = btn('', 'zn-carte-btn', () => { chosen = null; client.act('aveugle', { from, index: i }); });
      b.dataset.dos = String(i);
      b.dataset.focus = `dos-${i}`;
      b.setAttribute('aria-label', `Carte ${i + 1}, face cachée`);
      b.append(carte(null, 70));
      row.append(b);
    }
    d.append(row);
    return d;
  }

  /** Panneau central : victoire, attente, choix en cours ou plateau normal. */
  function centre(v: View, mine: boolean): HTMLElement {
    if (v.winner) return renderPlateau(v, mine);
    if (v.pending) {
      const { k, who } = v.pending;
      if (!who.includes(v.me)) {
        const b = panneau(`${who.map((p) => client.nameOf(p)).join(', ')} ${who.length > 1 ? 'choisissent' : 'choisit'}…`);
        b.classList.add('zn-attente');
        b.setAttribute('role', 'status');
        return b;
      }
      return k === 'aveugle' ? aveugle(v) : choixVictime(v, k);
    }
    if (mine && armed && v.step === 'jouer') return carteJouer(v, armed);
    return renderPlateau(v, mine);
  }

  function renderMain(v: View, canPlay: boolean): HTMLElement {
    const main = el('div', 'zn-main');
    // La main tient entre x=260 et x=1030 : au-delà de 5 cartes, elles se chevauchent (marge négative calculée).
    const n = v.hand.length;
    const pas = n <= 5 ? 142 : Math.floor((770 - 128) / (n - 1));
    for (const k of v.hand) {
      const c = CARDS[k];
      const cher = c.cost > v.suns || (k === 'larguer' && v.corde2) || (k === 'bourrasque' && v.seats.every((p) => p === v.me || (v.cards[p] ?? 0) < 2));
      const b = btn('', `zn-carte-btn${cher ? ' zn-carte-btn--cher' : ''}`, () => {
        if (!canPlay || cher) return;
        const grappinSansCible = k === 'grappin' && v.seats.every((p) => p === v.me || (v.cards[p] ?? 0) === 0);
        if (!grappinSansCible && (CIBLE_CARTES.includes(k) || DIR_CARTES.includes(k))) { armed = k; chosen = null; rerender(); }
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
    const blind = v.pending?.k === 'aveugle' && v.pending.who.includes(v.me);
    if ((!armed && !blind) || (armed && chosen && whyNot(v, armed, chosen))) chosen = null;
    if (!v.pending) sel = [];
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
    const mode: Mode = canGive ? 'donner' : canPlay && armed !== null && CIBLE_CARTES.includes(armed) ? 'jouer' : blind ? 'aveugle' : null;
    const others = v.seats.filter((p) => p !== v.me);
    const arc = el('div', 'zn-arc');
    others.forEach((p, i) => arc.append(renderOpponent(v, p, i, others.length, mode)));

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

    // Pendant un choix (garder / aveugle) ou une carte armée, le panneau central s'étend : pas de rangée de main dessous.
    const choix = (!!v.pending && v.pending.who.includes(v.me)) || armed !== null;
    if (choix) page.classList.add('zn-ecran--libre');
    page.append(bar, arc, centre(v, mine), moi);
    if (!choix) page.append(renderMain(v, canPlay));
    page.append(journal);
    if (v.winner) {
      const b = el('div', 'zn-victoire');
      b.setAttribute('role', 'status');
      b.append(el('span', 'zn-plateau-titre', `${client.nameOf(v.winner)} atteint le zénith !`));
      page.append(b);
    }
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
