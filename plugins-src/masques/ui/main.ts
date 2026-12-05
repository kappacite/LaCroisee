// Interface « Masques » : transcription des maquettes de direction artistique (écran 1366×768, mis à l'échelle de la fenêtre).
// Hors du lot typé (DOM) ; couvert par main.test.ts.
import '@webgames/sdk/theme.css';
import './style.css';
import { connect, type GameClient } from '@webgames/sdk/client';
import { HOUSES, PERSOS, type Invite, type Where } from '../src/core.ts';
import type { View } from '../src/rules.ts';
import { dos, el, face, jeton, maison } from './art.ts';

type PV = Parameters<Parameters<GameClient<View>['onView']>[0]>[0];
const W = 1366;
const H = 768;
const ROUNDS = 6;
const PHASES = { placement: 'Placement', resolution: 'Résolution', fin: 'Fin du bal' };
const plural = (n: number, w: string): string => `${n} ${w}${n > 1 ? 's' : ''}`;
const whereKey = (w: Where): string => (w.k === 'pile' ? `pile-${w.i}` : w.k);

function btn(text: string, cls: string, onclick?: () => void): HTMLButtonElement {
  const b = el('button', cls, text);
  b.type = 'button';
  if (onclick) b.onclick = onclick;
  return b;
}

export function mount(root: HTMLElement, client: GameClient<View>): void {
  root.classList.add('mq');
  const stage = el('div', 'mq-stage');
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
  let sel: number | null = null; // id de la carte choisie dans ma main
  let placed = new Set<number>(); // maisons que j'ai déjà posées cette manche (déduit des cartes qui quittent ma main)
  let placedRound = 0;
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

  const poser = (card: number, where: Where): void => { client.act('poser', { card, where }); };

  function renderJoueur(v: View, p: string): HTMLElement {
    const houses = v.houses[p] ?? [];
    const d = el('div', 'mq-joueur');
    if (v.waiting?.who === p) d.classList.add('mq-joueur--actif');
    const ms = el('div', 'mq-maisons');
    for (const h of houses) ms.append(maison(h));
    const out = v.out.filter((i) => i.owner === p).length;
    const etat = v.waiting?.who === p ? (v.waiting.k === 'placer' ? (p === v.me ? 'À toi de poser' : 'Pose') : 'Décide') : v.phase === 'placement' ? 'Attend' : '';
    const ident = el('div', 'mq-ident');
    ident.append(
      el('b', '', `${client.nameOf(p)}${p === v.me ? ' (toi)' : ''} · ${houses.map((h) => HOUSES[h]!.name).join(' et ')}`),
      el('span', '', [`${v.handCounts[p] ?? 0} en main`, out ? plural(out, 'éliminé') : '', etat].filter(Boolean).join(' · ')),
    );
    const f = el('span', 'mq-faveur');
    f.title = 'Faveur';
    f.append(jeton(), el('span', '', String(v.scores[p] ?? 0)));
    f.setAttribute('aria-label', `Faveur : ${v.scores[p] ?? 0}`);
    d.append(ms, ident, f);
    return d;
  }

  function renderPile(v: View, i: number, chosen: Invite | undefined, onPile: boolean): HTMLElement {
    const c = v.cortege[i]!;
    const visible = c.p !== null;
    const nom = visible ? PERSOS[c.p!].name : '';
    const label = `${visible ? `${nom}${c.masked ? ' (masqué, à toi)' : ''}` : 'Invité masqué'}, maison ${HOUSES[c.house]!.name}${c.favor ? `, ${c.favor} Faveur` : ''}${c.height > 1 ? `, pile de ${c.height}` : ''}`;
    const d = onPile ? btn('', 'mq-pile mq-pile--cible', () => poser(chosen!.id, { k: 'pile', i })) : el('div', 'mq-pile');
    d.setAttribute('aria-label', label);
    if (onPile) d.dataset.where = `pile-${i}`;
    if (onPile) d.dataset.focus = `pile-${i}`;
    if (v.current === i) d.classList.add('mq-pile--halo');
    if (c.resolved) d.classList.add('mq-pile--fait');
    for (let k = Math.min(c.height - 1, 6); k >= 1; k--) {
      const b = el('div', 'mq-bord');
      b.style.transform = `translateY(${-5 * k}px)`;
      d.append(b);
    }
    d.append(visible && !c.masked ? face(c.p!, c.house, false) : dos(c.house));
    if (c.favor > 0) d.append(jeton(c.favor));
    if (onPile) d.append(el('span', 'mq-sur', 'Sur ta pile'));
    return d;
  }

  function renderTapis(v: View, chosen: Invite | undefined): HTMLElement {
    const t = el('div', 'mq-tapis');
    const bouts = el('div', 'mq-bouts');
    bouts.append(el('span', '', '← Premier du cortège'), el('span', '', `Le cortège · ${plural(v.cortege.reduce((n, c) => n + c.height, 0), 'invité')}`), el('span', '', 'Dernier du cortège →'));
    const rang = el('div', 'mq-rang');
    const can = (w: Where): boolean => !!chosen && v.whereOptions.some((o) => whereKey(o) === whereKey(w))
      && (w.k !== 'pile' || v.cortege[w.i]?.house === chosen.house);
    const slot = (w: Where): void => {
      if (!can(w)) return;
      const b = btn('Poser ici', 'mq-case', () => poser(chosen!.id, w));
      b.dataset.where = whereKey(w);
      b.dataset.focus = `case-${whereKey(w)}`;
      rang.append(b);
    };
    slot({ k: 'centre' });
    slot({ k: 'gauche' });
    v.cortege.forEach((_, i) => rang.append(renderPile(v, i, chosen, can({ k: 'pile', i }))));
    slot({ k: 'droite' });
    const defile = el('div', 'mq-defile');
    defile.dataset.focus = 'cortege';
    defile.tabIndex = 0;
    defile.setAttribute('role', 'region');
    defile.setAttribute('aria-label', 'Le cortège (défilement horizontal)');
    defile.append(rang);
    const myTurn = v.waiting?.k === 'placer' && v.waiting.who === v.me;
    t.append(bouts, defile, el('div', 'mq-aide', myTurn
      ? chosen ? 'Pose ton invité masqué à un bout du cortège, ou par-dessus un de tes invités (cadre or).' : 'Choisis un invité dans ta main.'
      : v.cortege.length === 0 ? 'Le cortège est vide.' : ''));
    return t;
  }

  function renderMain(v: View, myTurn: boolean): HTMLElement {
    const main = el('div', myTurn ? 'mq-main' : 'mq-main mq-main--figee');
    const hand = [...v.hand].sort((a, b) => a.house - b.house);
    const n = hand.length;
    const pas = n > 6 ? (940 - 16 - 136) / (n - 1) : 150; // trop de cartes : elles se chevauchent
    hand.forEach((c, k) => {
      const ok = myTurn && !placed.has(c.house);
      const b = btn('', 'mq-ncarte', () => { sel = sel === c.id ? null : c.id; rerender(); });
      b.dataset.card = String(c.id);
      b.dataset.focus = `carte-${c.id}`;
      b.disabled = !ok;
      b.setAttribute('aria-pressed', String(sel === c.id));
      b.setAttribute('aria-label', `${PERSOS[c.p].name}, maison ${HOUSES[c.house]!.name} : ${PERSOS[c.p].text}`);
      if (myTurn && !ok) b.classList.add('mq-ncarte--non');
      if (sel === c.id) b.classList.add('mq-ncarte--choisie');
      if (k > 0 && pas < 150) b.style.marginLeft = `${pas - 150}px`;
      b.append(face(c.p, c.house, true));
      main.append(b);
    });
    return main;
  }

  function render(v0: PV): void {
    const v = v0.view;
    const myTurn = v.waiting?.k === 'placer' && v.waiting.who === v.me;
    if (placedRound !== v.round) { placed = new Set(); placedRound = v.round; }
    if (last && last.view.round === v.round) {
      for (const c of last.view.hand) if (!v.hand.some((x) => x.id === c.id)) placed.add(c.house);
    }
    if (!myTurn || !v.hand.some((c) => c.id === sel && !placed.has(c.house))) sel = null;
    const chosen = v.hand.find((c) => c.id === sel);
    const active = document.activeElement as HTMLElement | null;
    const fk = active && stage.contains(active) ? active.dataset?.focus : undefined;
    const scroll = stage.querySelector<HTMLElement>('.mq-defile')?.scrollLeft ?? 0;

    const page = el('div', 'mq-ecran');
    const bar = el('div', 'mq-bar');
    bar.append(
      el('span', 'mq-logo', 'Masques'),
      el('span', 'mq-phase', `Manche ${v.round} sur ${ROUNDS} · ${PHASES[v.phase]}`),
      el('span', 'mq-premier', `Premier joueur : ${client.nameOf(v.first)}`),
    );
    const joueurs = el('div', 'mq-joueurs');
    for (const p of v.seats) joueurs.append(renderJoueur(v, p));

    const bas = el('div', 'mq-bas');
    const titre = el('div', 'mq-main-titre');
    const deck = Object.values(v.deckCounts).reduce((a, b) => a + b, 0);
    titre.append(el('b', '', 'Tes invités'), el('span', '', `${v.hand.length} en main${deck ? ` · ${plural(deck, 'invité')} à venir` : ''} · 3 restés au vestiaire par maison (tirés au hasard, jamais joués)`));
    bas.append(titre, renderMain(v, myTurn));

    const gaz = el('div', 'mq-gazette');
    const lignes = el('div', 'mq-lignes');
    lignes.setAttribute('aria-live', 'polite');
    lignes.setAttribute('role', 'log');
    for (const l of [...v.log].reverse()) lignes.append(el('span', '', say(l)));
    gaz.append(el('b', '', 'Gazette du bal'), lignes);
    if (myTurn) {
      const go = btn(chosen ? `Poser ${PERSOS[chosen.p].name}` : 'Poser un invité', 'mq-poser', () => {
        const w: Where | undefined = v.whereOptions.find((o) => o.k === 'centre') ?? v.whereOptions.find((o) => o.k === 'droite');
        if (chosen && w) poser(chosen.id, w);
      });
      go.disabled = !chosen;
      go.dataset.focus = 'poser';
      go.title = 'Pose l’invité à la fin du cortège';
      gaz.append(go);
    } else if (v.phase === 'placement' && v.waiting) {
      gaz.append(el('p', 'mq-attente', `En attente de ${client.nameOf(v.waiting.who)} (placement)…`));
    } else if (v.phase === 'resolution' && v.waiting) {
      gaz.append(el('p', 'mq-attente', `En attente de ${client.nameOf(v.waiting.who)} (${v.waiting.k === 'masque' ? 'masque ou démasquage' : 'choix de la cible'})…`));
    } else if (v.phase === 'fin') {
      gaz.append(el('p', 'mq-attente', 'Le bal est terminé.'));
    }

    page.append(bar, joueurs, renderTapis(v, chosen), bas, gaz);
    if (error) {
      const a = el('div', 'wg-toast mq-toast', error);
      a.setAttribute('role', 'alert');
      page.append(a);
    }
    stage.replaceChildren(page);
    const defile = stage.querySelector<HTMLElement>('.mq-defile');
    if (defile) {
      defile.scrollLeft = scroll;
      stage.querySelector<HTMLElement>('.mq-pile--halo')?.scrollIntoView?.({ inline: 'center', block: 'nearest' });
    }
    if (fk) stage.querySelector<HTMLElement>(`[data-focus="${fk}"]`)?.focus();
  }

  client.onView((pv) => { render(pv); last = pv; });
  client.onError((e) => showError(e.message));
}

const app = typeof document === 'undefined' ? null : document.getElementById('app');
if (app) mount(app, connect<View>());
