// Interface « Masques » : transcription des maquettes de direction artistique (écran 1366×768, mis à l'échelle de la fenêtre).
// Hors du lot typé (DOM) ; couvert par main.test.ts.
import '@webgames/sdk/theme.css';
import './style.css';
import { connect, type GameClient } from '@webgames/sdk/client';
import { HOUSES, PERSOS, type Choice, type Invite, type Where } from '../src/core.ts';
import type { View } from '../src/rules.ts';
import { dos, el, face, jeton, maison } from './art.ts';

type PV = Parameters<Parameters<GameClient<View>['onView']>[0]>[0];
const W = 1366;
const H = 768;
const ROUNDS = 6;
const PHASES = { placement: 'Placement', resolution: 'Résolution', fin: 'Fin du bal' };
const plural = (n: number, w: string): string => `${n} ${w}${n > 1 ? 's' : ''}`;
const whereKey = (w: Where): string => (w.k === 'pile' ? `pile-${w.i}` : w.k);

/** Choix de cible en cours : piles cliquables, repères d'insertion (Décret), pile retirée de la rangée, consigne. */
interface Decision { piles: number[]; slots: number[]; removed: number; aide: string; pick(c: { pile?: number; to?: number }): void }
type Dim = 'copy' | 'target' | 'to';
const AIDES: Record<Dim, string> = {
  copy: 'Choisis le voisin démasqué que ton Comédien copie.',
  target: 'Choisis ta cible : les invités cerclés d’or.',
  to: 'Choisis le nouvel emplacement de la carte déplacée.',
};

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
  let pick: Choice = {}; // étapes déjà choisies d'une cible à plusieurs temps
  let lastPanneau = ''; // décision affichée au dernier rendu (pour donner le focus à son bouton une seule fois)
  let lastCurrent: number | null = null; // pile en cours de résolution au dernier rendu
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
      el('b', '', `${client.nameOf(p)}${p === v.me ? ' (toi)' : ''}`),
      el('span', '', [`${v.handCounts[p] ?? 0} en main`, out ? plural(out, 'éliminé') : '', etat].filter(Boolean).join(' · ')),
    );
    const f = el('span', 'mq-faveur');
    f.title = 'Faveur';
    f.append(jeton(), el('span', '', String(v.scores[p] ?? 0)));
    f.setAttribute('aria-label', `Faveur : ${v.scores[p] ?? 0}`);
    d.append(ms, ident, f);
    return d;
  }

  function renderPile(v: View, i: number, onClick: (() => void) | undefined, verbe: string, estompe = false): HTMLElement {
    const c = v.cortege[i]!;
    const visible = c.p !== null;
    const nom = visible ? PERSOS[c.p!].name : '';
    const label = `${visible ? `${nom}${c.masked ? ' (masqué, à toi)' : ''}` : 'Invité masqué'}, maison ${HOUSES[c.house]!.name}${c.favor ? `, ${c.favor} Faveur` : ''}${c.height > 1 ? `, pile de ${c.height}` : ''}`;
    const onPile = !!onClick;
    const d = onClick ? btn('', 'mq-pile mq-pile--cible', onClick) : el('div', 'mq-pile');
    d.setAttribute('aria-label', onPile ? `${verbe} : ${label}` : label);
    if (onPile) d.dataset.where = `pile-${i}`;
    if (onPile) d.dataset.focus = `pile-${i}`;
    if (estompe) d.classList.add('mq-pile--estompe');
    if (v.current === i) d.classList.add('mq-pile--halo');
    if (c.resolved) d.classList.add('mq-pile--fait');
    for (let k = Math.min(c.height - 1, 6); k >= 1; k--) {
      const b = el('div', 'mq-bord');
      b.style.transform = `translateY(${-5 * k}px)`;
      d.append(b);
    }
    if (visible && c.masked) { // mon invité masqué : je vois sa face, estompée, avec un badge
      const f = face(c.p!, c.house, false);
      f.classList.add('mq-face--masque');
      d.append(f, el('span', 'mq-badge', 'Masqué'));
    } else d.append(visible ? face(c.p!, c.house, false) : dos(c.house));
    if (c.favor > 0) d.append(jeton(c.favor));
    if (onPile && verbe === 'Poser sur') d.append(el('span', 'mq-sur', 'Sur ta pile'));
    return d;
  }

  function renderTapis(v: View, chosen: Invite | undefined, dec: Decision | null): HTMLElement {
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
      b.setAttribute('aria-label', `Poser ${{ gauche: 'à gauche du cortège', droite: 'à droite du cortège', centre: 'au centre', pile: 'sur la pile' }[w.k]}`);
      rang.append(b);
    };
    slot({ k: 'centre' });
    slot({ k: 'gauche' });
    if (dec) {
      // Cible : piles visables cerclées d'or, autres estompées ; Décret : repères d'insertion entre les piles restantes.
      const retire = dec.removed;
      let rang_ = 0;
      const marque = (t: number): void => {
        if (!dec.slots.includes(t)) return;
        const b = btn('Ici', 'mq-case', () => dec.pick({ to: t }));
        b.dataset.focus = `to-${t}`;
        b.setAttribute('aria-label', `Placer à la position ${t + 1} du cortège`);
        rang.append(b);
      };
      v.cortege.forEach((_, i) => {
        if (i !== retire) marque(rang_++);
        rang.append(renderPile(v, i, dec.piles.includes(i) ? () => dec.pick({ pile: i }) : undefined, 'Viser', !dec.piles.includes(i)));
      });
      marque(rang_);
    } else {
      v.cortege.forEach((_, i) => rang.append(renderPile(v, i, can({ k: 'pile', i }) ? () => poser(chosen!.id, { k: 'pile', i }) : undefined, 'Poser sur')));
    }
    slot({ k: 'droite' });
    const defile = el('div', 'mq-defile');
    defile.dataset.focus = 'cortege';
    defile.tabIndex = 0;
    defile.setAttribute('role', 'region');
    defile.setAttribute('aria-label', 'Le cortège (défilement horizontal)');
    defile.append(rang);
    const myTurn = v.waiting?.k === 'placer' && v.waiting.who === v.me;
    const surPile = v.cortege.some((_, i) => can({ k: 'pile', i }));
    const qui = v.waiting && v.waiting.k !== 'placer' ? v.waiting.who : null;
    t.append(bouts, defile, el('div', 'mq-aide', dec ? dec.aide : qui && qui !== v.me ? `${client.nameOf(qui)} décide…` : myTurn
      ? chosen ? `Pose ton invité masqué à un bout du cortège${surPile ? ', ou par-dessus un de tes invités (cadre or)' : ''}.` : 'Choisis un invité dans ta main.'
      : v.cortege.length === 0 ? 'Le cortège est vide.' : ''));
    return t;
  }

  function renderMain(v: View, myTurn: boolean): HTMLElement {
    const main = el('div', myTurn ? 'mq-main' : 'mq-main mq-main--figee');
    const hand = [...v.hand].sort((a, b) => a.house - b.house);
    const n = hand.length;
    const pas = n > 6 ? (940 - 16 - 136) / (n - 1) : 150; // trop de cartes : elles se chevauchent
    hand.forEach((c, k) => {
      const ok = myTurn && !v.placed.includes(c.house);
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

  /** Prochaine étape du choix de cible : la première dimension (copie, cible, place) où il reste plusieurs possibilités. */
  function decision(v: View): Decision | null {
    if (v.waiting?.k !== 'cible' || v.waiting.who !== v.me || v.options.length < 2) return null;
    const left = v.options.filter((o) => (['copy', 'target', 'to'] as Dim[]).every((d) => pick[d] === undefined || o[d] === pick[d]));
    const dim = (['copy', 'target', 'to'] as Dim[]).find((d) => pick[d] === undefined && new Set(left.map((o) => o[d])).size > 1);
    if (!dim || left.length < 2) return null;
    const vals = [...new Set(left.map((o) => o[dim]!))];
    const decret = dim === 'target' && left.some((o) => o.to !== undefined);
    const t = pick.target ?? (new Set(left.map((o) => o.target)).size === 1 ? left[0]!.target : undefined); // cible unique : jamais demandée
    return {
      piles: dim === 'to' ? [] : vals, slots: dim === 'to' ? vals : [],
      removed: dim === 'to' && t !== undefined && v.cortege[t]?.height === 1 ? t : -1,
      aide: decret ? 'Choisis la carte à déplacer.' : AIDES[dim],
      pick: ({ pile, to }) => {
        pick = { ...pick, [dim]: dim === 'to' ? to : pile };
        const rest = v.options.filter((o) => (['copy', 'target', 'to'] as Dim[]).every((d) => pick[d] === undefined || o[d] === pick[d]));
        if (rest.length === 1) { client.act('cible', { choice: rest[0]! }); pick = {}; } else rerender();
      },
    };
  }

  function renderDecision(v: View, dec: Decision | null): HTMLElement {
    const d = el('div', 'mq-decision');
    d.setAttribute('role', 'group');
    const c = v.current === null ? undefined : v.cortege[v.current];
    const nom = c?.p ? PERSOS[c.p].name : 'invité';
    const ton = c?.p === 'comtesse' || c?.p === 'espionne' ? 'Ta' : 'Ton';
    if (v.waiting?.k === 'masque') {
      const gain = c ? (c.p === 'traquenard' ? 1 : c.favor * (c.p === 'complot' ? 2 : 1)) : 0;
      d.setAttribute('aria-label', `${ton} ${nom}, masqué`);
      d.append(el('b', 'mq-dec-titre', `${ton} ${nom}, masqué`), el('p', '', c?.p ? PERSOS[c.p].text : ''));
      const garde = btn('Laisser masqué (+1)', 'mq-poser mq-poser--calme', () => client.act('masque', { garder: true }));
      garde.dataset.focus = 'garder';
      const demasque = btn(`Démasquer (gain annoncé : ${gain} Faveur)`, 'mq-poser', () => client.act('masque', { garder: false }));
      demasque.dataset.focus = 'demasquer';
      d.append(garde, demasque);
    } else if (dec) {
      d.setAttribute('aria-label', `${ton} ${nom} : choisis`);
      d.append(el('b', 'mq-dec-titre', `${ton} ${nom}`));
      const copie = pick.copy === undefined ? undefined : v.cortege[pick.copy]?.p;
      if (copie) d.append(el('p', 'mq-copie', `Copie : ${PERSOS[copie].name} — ${PERSOS[copie].text.replace(/^./, (x) => x.toLowerCase()).replace(/\.$/, '')}`));
      d.append(el('p', '', dec.aide));
      if (pick.copy !== undefined || pick.target !== undefined) d.append(btn('Recommencer le choix', 'mq-poser mq-poser--calme', () => { pick = {}; rerender(); }));
    }
    return d;
  }

  function renderFin(v: View): HTMLElement {
    const d = el('div', 'mq-fin');
    d.setAttribute('role', 'region');
    d.setAttribute('aria-label', 'Fin du bal');
    d.append(el('b', 'mq-dec-titre', 'Fin du bal'));
    const liste = el('ol');
    [...v.seats].sort((a, b) => Number(v.winners?.includes(b)) - Number(v.winners?.includes(a)) || (v.scores[b] ?? 0) - (v.scores[a] ?? 0)).forEach((p) => {
      const li = el('li', v.winners?.includes(p) ? 'mq-gagnant' : '');
      li.append(el('span', '', `${client.nameOf(p)}${p === v.me ? ' (toi)' : ''}${v.winners?.includes(p) ? ' · vainqueur' : ''}`), el('b', '', `${v.scores[p] ?? 0} Faveur`));
      liste.append(li);
    });
    d.append(liste, el('p', '', 'En cas d’égalité de Faveur, l’avantage va au joueur qui a le plus d’invités dans le cortège ; sinon la victoire est partagée.'));
    return d;
  }

  function render(v0: PV): void {
    const v = v0.view;
    const myTurn = v.waiting?.k === 'placer' && v.waiting.who === v.me;
    if (!myTurn || !v.hand.some((c) => c.id === sel && !v.placed.includes(c.house))) sel = null;
    const chosen = v.hand.find((c) => c.id === sel);
    if (v.current !== lastCurrent || v.waiting?.k !== 'cible') pick = {};
    const dec = decision(v);
    const panneau = v.waiting?.who === v.me && (v.waiting.k === 'masque' || !!dec);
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
    const deck = (v.houses[v.me] ?? []).reduce((a, h) => a + (v.deckCounts[h] ?? 0), 0); // mes pioches seulement
    titre.append(el('b', '', 'Tes invités'), el('span', '', `${v.hand.length} en main${deck ? ` · ${plural(deck, 'invité')} à venir` : ''} · 3 restés au vestiaire par maison (tirés au hasard, jamais joués)`));
    if (panneau) bas.append(renderDecision(v, dec));
    else bas.append(titre, renderMain(v, myTurn));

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

    page.append(bar, joueurs, renderTapis(v, chosen, dec), bas, gaz);
    if (v.phase === 'fin') page.append(renderFin(v));
    if (error) {
      const a = el('div', 'wg-toast mq-toast', error);
      a.setAttribute('role', 'alert');
      page.append(a);
    }
    stage.replaceChildren(page);
    const defile = stage.querySelector<HTMLElement>('.mq-defile');
    if (defile) {
      defile.scrollLeft = scroll;
      if (v.current !== lastCurrent) stage.querySelector<HTMLElement>('.mq-pile--halo')?.scrollIntoView?.({ inline: 'center', block: 'nearest' });
    }
    lastCurrent = v.current;
    if (fk) stage.querySelector<HTMLElement>(`[data-focus="${fk}"]`)?.focus();
    const pk = panneau ? `${v.current}-${v.waiting!.k}` : '';
    if (pk && pk !== lastPanneau) stage.querySelector<HTMLElement>('.mq-decision button, .mq-pile--cible, .mq-case[data-focus^="to-"]')?.focus();
    lastPanneau = pk;
  }

  client.onView((pv) => { render(pv); last = pv; });
  client.onError((e) => showError(e.message));
}

const app = typeof document === 'undefined' ? null : document.getElementById('app');
if (app) mount(app, connect<View>());
