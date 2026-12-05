// Interface « Sylve » : transcription des maquettes de direction artistique (écran 1366×768, mis à l'échelle de la fenêtre).
// Hors du lot typé (DOM) ; couvert par main.test.ts.
import '@webgames/sdk/theme.css';
import './style.css';
import { connect, type GameClient } from '@webgames/sdk/client';
import type { Need, Owned } from '../src/core.ts';
import type { View } from '../src/rules.ts';
import { FOY, GAR, REC, de, eclat, el, label, mini, nom, numeros, recrue, texte } from './art.ts';

type PV = Parameters<Parameters<GameClient<View>['onView']>[0]>[0];
type Pl = View['players'][string];
const W = 1366;
const H = 768;
const COL_H = 220; // hauteur d'une colonne du bosquet
const MINI_H = 72;
const MAX_VUES = 6; // cartes dessinées par colonne avant le compteur « +N »
const plural = (n: number, w: string, ws = `${w}s`): string => `${n} ${n > 1 ? ws : w}`;
const EMPTY: Pl = { eclats: 0, foyers: [], recrues: [], gardiens: [], mainCount: 0 };

/** Consigne de chaque besoin de choix ; Task 5 y ajoutera les panneaux de sélection de cartes. */
const CONSIGNES: Record<Need['k'], (n: Need) => string> = {
  joueur: () => 'Choisis un joueur.',
  oui: () => 'Veux-tu utiliser cet effet ?',
  clairiere: () => 'Choisis une carte de la clairière.',
  recrues: (n) => `Choisis jusqu’à ${plural((n as { n: number }).n, 'recrue')} adverse${(n as { n: number }).n > 1 ? 's' : ''}.`,
  propre: () => 'Choisis une de tes recrues.',
  gardien: () => 'Choisis un Gardien éveillé.',
};

function btn(text: string, cls: string, onclick?: () => void): HTMLButtonElement {
  const b = el('button', cls, text);
  b.type = 'button';
  if (onclick) b.onclick = onclick;
  return b;
}
/** Bouton d'action : grisé avec sa raison (infobulle et aria-description) quand il n'est pas permis. */
function action(text: string, cls: string, why: string | null, onclick: () => void, focus: string): HTMLButtonElement {
  const b = btn(text, cls, onclick);
  b.dataset.focus = focus;
  b.disabled = why !== null;
  if (why) { b.title = why; b.setAttribute('aria-description', why); }
  return b;
}

/** Ordre de la file d'éveil : joueur du tour puis sens horaire. */
const fromTurn = (v: View): string[] => { const i = v.seats.indexOf(v.turn); return [...v.seats.slice(i), ...v.seats.slice(0, i)]; };

/** Ce qui s'éveille sur ce total (Foyers, Gardiens actifs du joueur du tour, recrues), dans l'ordre de la file. */
function wakes(v: View, total: number): (Owned & { owner: string })[] {
  // ponytail: recalculé depuis la vue ; une carte gagnée ou perdue pendant la résolution change la liste (le jeu, lui, a figé sa file).
  const out: (Owned & { owner: string })[] = [];
  for (const p of v.onlyActive ? [v.turn] : fromTurn(v)) {
    const pl = v.players[p] ?? EMPTY;
    for (const c of pl.foyers) if (FOY[c.card]?.ns.includes(total)) out.push({ ...c, owner: p });
    if (p === v.turn) for (const c of pl.gardiens) if (GAR[c.card]?.n === total) out.push({ ...c, owner: p });
    for (const c of pl.recrues) if (REC[c.card]?.n === total) out.push({ ...c, owner: p });
  }
  return out;
}

export function mount(root: HTMLElement, client: GameClient<View>): void {
  root.classList.add('sy');
  const stage = el('div', 'sy-stage');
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
  let sel: { slot: number; card: string } | null = null; // carte de la clairière choisie pour Recruter
  let eveil = false; // écran d'éveil ouvert (Task 5)
  let error = '';
  let errTimer: ReturnType<typeof setTimeout> | undefined;
  const rerender = (): void => { if (last) render(last); };

  /** « @{id} » → pseudo ; toujours affiché par textContent. */
  const say = (s: string): string => s.replace(/@\{([^}]*)\}/g, (_, id: string) => client.nameOf(id));
  const qui = (v: View, p: string): string => (p === v.me ? 'toi' : client.nameOf(p));
  const choisir = (choice: unknown): void => client.act('choisir', { choice });

  function showError(msg: string): void {
    error = say(msg);
    clearTimeout(errTimer);
    errTimer = setTimeout(() => { error = ''; rerender(); }, 4000);
    rerender();
  }

  /** Raison commune pour laquelle je ne peux pas agir maintenant, ou null. */
  function busy(v: View): string | null {
    if (v.winners) return 'La partie est terminée.';
    if (v.pending) return v.pending.who === v.me ? 'Termine d’abord ton choix.' : `En attente du choix de ${client.nameOf(v.pending.who)}.`;
    return v.turn === v.me ? null : 'Ce n’est pas ton tour.';
  }
  function whyRecruit(v: View): string | null {
    const me = v.players[v.me] ?? EMPTY;
    return busy(v) ?? (v.recruited ? 'Tu as déjà recruté ce tour-ci.'
      : me.eclats < v.recruitCost ? `Il te faut ${v.recruitCost} Éclats pour recruter.` : null);
  }
  function whyAwaken(v: View): string | null {
    const me = v.players[v.me] ?? EMPTY;
    return busy(v) ?? (v.awoke ? 'Tu as déjà éveillé un Gardien ce tour-ci.'
      : v.main.length === 0 ? 'Tu n’as aucun Gardien en main.'
      : me.recrues.length < v.sacrificeCost ? `Il te faut ${v.sacrificeCost} recrues à sacrifier pour éveiller un Gardien.` : null);
  }

  function renderAdv(v: View, p: string, total: number | null): HTMLElement {
    const pl = v.players[p] ?? EMPTY;
    const d = el('div', 'sy-adv');
    if ((v.pending?.who ?? v.turn) === p && !v.winners) d.classList.add('sy-adv--actif');
    const tete = el('div', 'sy-adv-tete');
    const e = el('span', 'sy-ecl', String(pl.eclats));
    e.prepend(eclat(14));
    e.setAttribute('aria-label', plural(pl.eclats, 'Éclat'));
    tete.append(el('b', '', client.nameOf(p)), e);
    // Foyers et recrues (et Gardiens actifs) fusionnés, sans doublons
    const ns = [...new Set([...pl.foyers, ...pl.gardiens, ...pl.recrues].flatMap((c) => numeros(c.card)))].sort((a, b) => a - b);
    const nums = el('span', 'sy-adv-ligne', 'Numéros : ');
    ns.forEach((n, i) => { if (i) nums.append(', '); nums.append(n === total ? el('b', '', String(n)) : String(n)); });
    const gard = pl.gardiens.length ? ` · Éveillés : ${pl.gardiens.map((c) => nom(c.card)).join(', ')}` : '';
    nums.append(gard);
    nums.title = [nums.textContent ?? '', ...pl.gardiens.map((c) => label(c.card))].join('\n');
    d.append(tete, el('span', 'sy-adv-info', `${plural(pl.gardiens.length, 'Gardien éveillé', 'Gardiens éveillés')} · ${plural(pl.recrues.length, 'recrue')} · ${pl.mainCount} en main`), nums);
    return d;
  }

  function renderClairiere(v: View): HTMLElement {
    const s = el('section', 'sy-clairiere');
    s.setAttribute('aria-label', 'La clairière');
    const t = el('div', 'sy-titre');
    t.append(el('b', '', 'La clairière'), el('span', '', `${plural(v.recruitCost, 'Éclat')} la recrue · pioche ${v.deckCount}`));
    const rang = el('div', 'sy-rang');
    const pick = v.pending?.who === v.me && v.pending.need.k === 'clairiere';
    const why = whyRecruit(v);
    v.clairiere.forEach((id, slot) => {
      const b = btn('', 'sy-slot', () => {
        if (pick) choisir(slot);
        else { sel = sel?.slot === slot ? null : { slot, card: id }; rerender(); }
      });
      b.dataset.slot = String(slot);
      b.dataset.focus = `slot-${slot}`;
      b.disabled = !pick && why !== null;
      if (!pick && why) b.title = why;
      b.setAttribute('aria-label', `${pick ? 'Prendre' : 'Choisir'} ${label(id)}`);
      b.setAttribute('aria-pressed', String(sel?.slot === slot));
      if (sel?.slot === slot || pick) b.classList.add('sy-slot--choisi');
      b.append(recrue(id));
      rang.append(b);
    });
    const pioche = el('div', 'sy-pioche');
    pioche.setAttribute('role', 'img');
    pioche.setAttribute('aria-label', `Pioche : ${plural(v.deckCount, 'carte')}${v.deckTop ? `, carte révélée sur le dessus : ${label(v.deckTop)}` : ''}`);
    if (v.deckTop) pioche.append(el('span', 'sy-revele', 'Révélée'), mini(v.deckTop));
    else pioche.append(eclat(26));
    pioche.append(el('span', 'sy-pioche-n', String(v.deckCount)));
    rang.append(pioche);
    s.append(t, rang);
    return s;
  }

  function renderDes(v: View): HTMLElement {
    const d = el('section', 'sy-des');
    d.setAttribute('aria-label', 'Les dés');
    const txt = el('div', 'sy-des-txt');
    if (!v.dice) {
      d.append(el('div', 'sy-de sy-de--vide'), el('div', 'sy-de sy-de--vide'));
      txt.append(el('b', '', v.turn === v.me ? 'Lance les dés' : `${client.nameOf(v.turn)} va lancer les dés`),
        el('span', '', v.onlyActive ? `Tour bonus du Chêne ancien : seules les cartes de ${qui(v, v.turn)} s’éveillent.` : 'Les cartes dont le numéro sort s’éveillent.'));
      d.append(txt);
      return d;
    }
    const total = v.dice[0] + v.dice[1];
    const w = wakes(v, total);
    d.append(de(v.dice[0]), de(v.dice[1]), el('span', 'sy-total', String(total)));
    const liste = el('span', '', w.length ? w.map((x) => `${nom(x.card)} (${qui(v, x.owner)})`).join(' · ') : 'Rien ne s’éveille.');
    liste.title = liste.textContent ?? '';
    txt.append(el('b', '', `Le ${total} s’éveille`), liste);
    const cur = v.queue[0];
    if (v.pending && cur) {
      const att = txt.appendChild(el('span', 'sy-des-attente', v.pending.who === v.me
        ? `${nom(cur.card)} : ${CONSIGNES[v.pending.need.k](v.pending.need)}`
        : `En attente de ${client.nameOf(v.pending.who)} : ${nom(cur.card)}.`));
      att.title = att.textContent ?? '';
    }
    d.append(txt);
    return d;
  }

  function renderBosquet(v: View, total: number | null): HTMLElement {
    const me = v.players[v.me] ?? EMPTY;
    const eveil = new Set(total === null ? [] : wakes(v, total).filter((w) => w.owner === v.me).map((w) => w.uid)); // même source que « Le N s'éveille »
    const s = el('section', 'sy-bosquet');
    s.setAttribute('aria-label', 'Ton bosquet');
    const t = el('div', 'sy-titre');
    const e = el('span', 'sy-ecl', plural(me.eclats, 'Éclat'));
    e.prepend(eclat(16));
    t.append(el('b', '', 'Ton bosquet'), e,
      el('span', 'sy-sous', `${me.gardiens.length} Gardien${me.gardiens.length > 1 ? 's' : ''} éveillé${me.gardiens.length > 1 ? 's' : ''} sur 3 · ${plural(me.recrues.length, 'recrue')}`));
    const grille = el('div', 'sy-grille');
    for (let n = 2; n <= 12; n++) {
      const cards = [
        ...me.foyers.filter((c) => FOY[c.card]?.ns.includes(n)),
        ...me.gardiens.filter((c) => GAR[c.card]?.n === n),
        ...me.recrues.filter((c) => REC[c.card]?.n === n),
      ];
      const col = el('div', 'sy-col');
      col.dataset.n = String(n);
      const h = el('span', `sy-coln${n === total ? ' sy-coln--total' : cards.length ? ' sy-coln--plein' : ''}`, String(n));
      const pile = el('div', 'sy-colpile');
      // trop de cartes : elles se chevauchent ; au-delà de MAX_VUES, les dernières sont comptées « +N »
      const vues = cards.length > MAX_VUES ? cards.slice(0, MAX_VUES - 1) : cards;
      const step = vues.length > 1 ? Math.min(MINI_H + 6, (COL_H - MINI_H - (vues.length < cards.length ? 22 : 0)) / (vues.length - 1)) : 0;
      vues.forEach((c, i) => {
        const m = mini(c.card);
        m.style.top = `${i * step}px`;
        if (n === total && eveil.has(c.uid)) m.classList.add('sy-eveil'); // un Foyer a deux colonnes
        pile.append(m);
      });
      if (vues.length < cards.length) {
        const reste = cards.slice(vues.length);
        const plus = el('span', `sy-plus${n === total && reste.some((c) => eveil.has(c.uid)) ? ' sy-plus--eveil' : ''}`, `+${reste.length}`);
        plus.setAttribute('role', 'img');
        plus.setAttribute('aria-label', `Et ${reste.map((c) => label(c.card)).join(' ; ')}`);
        plus.title = reste.map((c) => nom(c.card)).join(', ');
        pile.append(plus);
      }
      col.append(h, pile);
      grille.append(col);
    }
    const gard = el('div', 'sy-gardiens');
    const passifs = me.gardiens.filter((c) => GAR[c.card]?.n === null);
    if (passifs.length) gard.append(el('span', 'sy-sous', 'Éveillés :'), ...passifs.map((c) => chip(c.card, true)));
    gard.append(el('span', 'sy-sous', 'Tes Gardiens en main (cachés aux autres) :'), ...(v.main.length ? v.main.map((id) => chip(id, false)) : [el('span', 'sy-sous', 'aucun')]));
    s.append(t, grille, gard);
    return s;
  }

  function chip(id: string, eveille: boolean): HTMLElement {
    const g = GAR[id];
    const c = el('span', `sy-chip${eveille ? ' sy-chip--eveille' : ''}`, `${nom(id)} · ${g?.n ?? 'passif'}`);
    c.title = texte(id);
    c.setAttribute('role', 'img');
    c.setAttribute('aria-label', label(id));
    return c;
  }

  /** Panneau du choix en attente (le mien). Task 5 : panneaux de sélection pour recrues, propre et gardien. */
  function renderChoix(v: View, need: Need): HTMLElement {
    const d = el('div', 'sy-choix');
    d.setAttribute('role', 'group');
    const cur = v.queue[0];
    const titre = cur ? nom(cur.card) : 'Choix';
    d.setAttribute('aria-label', `${titre} : choisis`);
    d.append(el('b', 'sy-choix-titre', titre));
    if (cur) d.append(el('p', '', texte(cur.card)));
    d.append(el('p', 'sy-choix-consigne', CONSIGNES[need.k](need)));
    if (need.k === 'joueur') {
      for (const o of need.options) {
        const b = btn(o === 'stock' ? 'Le stock' : client.nameOf(o), 'sy-act sy-act--calme', () => choisir(o));
        b.dataset.focus = `opt-${o}`;
        d.append(b);
      }
    } else if (need.k === 'oui') {
      d.append(btn('Oui', 'sy-act', () => choisir(true)), btn('Non', 'sy-act sy-act--calme', () => choisir(false)));
    }
    return d;
  }

  function renderTour(v: View): HTMLElement {
    const d = el('aside', 'sy-tour');
    const mine = v.turn === v.me;
    d.append(el('b', 'sy-tour-titre', v.winners ? 'Partie terminée' : mine ? (v.onlyActive ? 'Ton tour bonus' : 'Ton tour') : `Tour de ${client.nameOf(v.turn)}`));
    if (v.pending?.who === v.me) d.append(renderChoix(v, v.pending.need));
    else if (mine && !v.winners) {
      const why = busy(v);
      if (v.rolled && v.dice) d.append(el('div', 'sy-fait', `✓ Lancer les dés (${v.dice[0] + v.dice[1]})`));
      else d.append(action('Lancer les dés', 'sy-act', why, () => client.act('lancer', {}), 'lancer'));
      const r = whyRecruit(v) ?? (sel ? null : 'Choisis une carte de la clairière.');
      const choisie = sel;
      d.append(
        action(choisie ? `Recruter ${nom(choisie.card)} · ${plural(v.recruitCost, 'Éclat')}` : `Recruter · ${plural(v.recruitCost, 'Éclat')}`,
          'sy-act', r, () => { if (choisie) client.act('recruter', { slot: choisie.slot }); sel = null; }, 'recruter'),
        action(`Éveiller un Gardien · ${plural(v.sacrificeCost, 'recrue')}`, 'sy-act sy-act--calme', whyAwaken(v), () => { eveil = true; rerender(); }, 'eveiller'),
        action('Finir le tour', 'sy-act sy-act--fin', why ?? (v.rolled ? null : 'Lance d’abord les dés.'), () => client.act('finir', {}), 'finir'),
      );
      if (v.replays > 0) d.append(el('span', 'sy-sous', `Chêne ancien : ${plural(v.replays, 'tour bonus', 'tours bonus')} à suivre.`));
    } else if (v.winners) {
      d.append(el('p', 'sy-attente', `Victoire de ${qui(v, v.winners[0]!)} !`));
    } else {
      d.append(el('p', 'sy-attente', v.pending ? `En attente du choix de ${client.nameOf(v.pending.who)}…` : `${client.nameOf(v.turn)} joue…`));
    }
    const lignes = el('div', 'sy-lignes');
    lignes.setAttribute('role', 'log');
    lignes.setAttribute('aria-live', 'polite');
    lignes.setAttribute('aria-label', 'Chronique');
    for (const l of v.log) lignes.append(el('span', '', say(l)));
    d.append(el('b', 'sy-chron', 'Chronique'), lignes);
    return d;
  }

  /** Écran d'éveil : Task 5. Place réservée pour qu'Éveiller ne casse pas la partie. */
  function renderEveil(): HTMLElement {
    const d = el('div', 'sy-eveil-ecran');
    d.setAttribute('role', 'dialog');
    d.setAttribute('aria-label', 'Éveiller un Gardien');
    const fermer = btn('Retour', 'sy-act sy-act--calme', () => { eveil = false; rerender(); });
    fermer.dataset.focus = 'eveil-retour';
    d.append(el('b', 'sy-choix-titre', 'Éveiller un Gardien'), fermer);
    return d;
  }

  function render(pv: PV): void {
    const v = pv.view;
    if (sel && v.clairiere[sel.slot] !== sel.card) sel = null;
    if (whyRecruit(v)) sel = null;
    if (whyAwaken(v)) eveil = false;
    const total = v.dice ? v.dice[0] + v.dice[1] : null;
    const active = document.activeElement as HTMLElement | null;
    const fk = active && stage.contains(active) ? active.dataset?.focus : undefined;

    const page = el('div', 'sy-ecran');
    const bar = el('div', 'sy-bar');
    bar.append(el('span', 'sy-logo', 'Sylve'),
      el('span', 'sy-qui', v.winners ? `Victoire de ${qui(v, v.winners[0]!)}` : `Tour de ${qui(v, v.turn)}`),
      el('span', 'sy-but', 'Victoire : 3 Gardiens éveillés et 10 Éclats'));
    const advs = el('div', v.seats.length > 4 ? 'sy-advs sy-advs--serre' : 'sy-advs');
    const i = v.seats.indexOf(v.me);
    for (const p of [...v.seats.slice(i + 1), ...v.seats.slice(0, Math.max(i, 0))]) advs.append(renderAdv(v, p, total));
    page.append(bar, advs, renderClairiere(v), renderDes(v), renderBosquet(v, total), renderTour(v));
    if (eveil) page.append(renderEveil());
    if (error) {
      const a = el('div', 'wg-toast sy-toast', error);
      a.setAttribute('role', 'alert');
      page.append(a);
    }
    stage.replaceChildren(page);
    const lignes = stage.querySelector<HTMLElement>('.sy-lignes');
    if (lignes) lignes.scrollTop = lignes.scrollHeight;
    if (fk) stage.querySelector<HTMLElement>(`[data-focus="${fk}"]`)?.focus();
  }

  client.onView((pv) => { last = pv; render(pv); });
  client.onError((e) => showError(e.message));
}

const app = typeof document === 'undefined' ? null : document.getElementById('app');
if (app) mount(app, connect<View>());
