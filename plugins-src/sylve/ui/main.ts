// Interface « Sylve » : transcription des maquettes de direction artistique (écran 1366×768, mis à l'échelle de la fenêtre).
// Hors du lot typé (DOM) ; couvert par main.test.ts.
import '@webgames/sdk/theme.css';
import './style.css';
import { connect, type GameClient } from '@webgames/sdk/client';
import { matches, type Need, type Owned } from '../src/core.ts';
import type { View } from '../src/rules.ts';
import { FOY, GAR, REC, de, eclat, el, feuille, label, mini, nom, numeros, recrue, texte } from './art.ts';

type PV = Parameters<Parameters<GameClient<View>['onView']>[0]>[0];
type Pl = View['players'][string];
const W = 1366;
const H = 768;
const COL_H = 220; // hauteur d'une colonne du bosquet
const MINI_H = 72;
const MAX_VUES = 6; // cartes dessinées par colonne avant le compteur « +N »
const plural = (n: number, w: string, ws = `${w}s`): string => `${n} ${n > 1 ? ws : w}`;
/** « A », « A et B », « A, B et C ». */
const liste = (xs: string[]): string => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} et ${xs[xs.length - 1]}`);
const EMPTY: Pl = { eclats: 0, foyers: [], recrues: [], gardiens: [], mainCount: 0 };

/** Consigne de chaque besoin de choix. */
const CONSIGNES: Record<Need['k'], (n: Need) => string> = {
  joueur: () => 'Choisis un joueur.',
  oui: () => 'Veux-tu utiliser cet effet ?',
  clairiere: () => 'Choisis une carte de la clairière.',
  recrues: (n) => { const k = (n as { n: number }).n; return k === 1 ? 'Choisis une recrue adverse.' : `Choisis jusqu’à ${k} recrues adverses.`; },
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
  let eveil = false; // écran d'éveil ouvert
  let garde: string | null = null; // Gardien choisi sur l'écran d'éveil
  let sacs: number[] = []; // recrues à sacrifier (uids)
  let picks: number[] = []; // recrues choisies pour un besoin « recrues »
  let finCachee = false; // écran de fin masqué pour revoir le plateau
  let error = '';
  let errTimer: ReturnType<typeof setTimeout> | undefined;
  const rerender = (): void => { if (last) render(last); };

  /** « @{id} » → pseudo ; toujours affiché par textContent. */
  const say = (s: string): string => s.replace(/@\{([^}]*)\}/g, (_, id: string) => client.nameOf(id));
  const qui = (v: View, p: string): string => (p === v.me ? 'toi' : client.nameOf(p));
  const choisir = (choice: unknown): void => client.act('choisir', { choice });
  const victoire = (v: View, w: string): string => (w === v.me ? 'Tu as gagné !' : `Victoire de ${client.nameOf(w)} !`);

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
        el('span', '', v.onlyActive ? `Tour bonus du Chêne ancien : seules ${v.turn === v.me ? 'tes cartes' : `les cartes de ${client.nameOf(v.turn)}`} s’éveillent.` : 'Les cartes dont le numéro sort s’éveillent.'));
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

  /** Panneau du choix en attente (le mien) ; recrues, propre et gardien se choisissent sur un écran plein (renderCibles). */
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
        const b = btn(o === 'stock' ? 'Le stock' : `${client.nameOf(o)} · ${plural(v.players[o]?.eclats ?? 0, 'Éclat')}`, 'sy-act sy-act--calme', () => choisir(o));
        b.dataset.focus = `opt-${o}`;
        d.append(b);
      }
    } else if (need.k === 'oui') {
      d.append(btn('Oui', 'sy-act', () => choisir(true)), btn('Non, ne rien faire', 'sy-act sy-act--calme', () => choisir(false)));
    } else if (need.k !== 'clairiere') {
      d.append(el('p', '', 'Fais ton choix sur l’écran des cartes.'));
    }
    return d;
  }

  function renderTour(v: View): HTMLElement {
    const d = el('aside', 'sy-tour');
    const mine = v.turn === v.me;
    d.append(el('b', 'sy-tour-titre', v.winners ? 'Partie terminée' : mine ? (v.onlyActive ? 'Ton tour bonus' : 'Ton tour') : `Tour de ${client.nameOf(v.turn)}`));
    if (v.pending?.who === v.me) d.append(renderChoix(v, v.pending.need));
    else if (v.pending) {
      const cur = v.queue[0];
      d.append(el('p', 'sy-attente', `${client.nameOf(v.pending.who)} choisit…`));
      if (cur) d.append(el('p', 'sy-sous', `Effet de ${nom(cur.card)}.`));
    } else if (mine && !v.winners) {
      const why = busy(v);
      if (v.rolled && v.dice) d.append(el('div', 'sy-fait', `✓ Lancer les dés (${v.dice[0] + v.dice[1]})`));
      else d.append(action('Lancer les dés', 'sy-act', why, () => client.act('lancer', {}), 'lancer'));
      const r = whyRecruit(v) ?? (sel ? null : 'Choisis une carte de la clairière.');
      const choisie = sel;
      d.append(
        action(choisie ? `Recruter ${nom(choisie.card)} · ${plural(v.recruitCost, 'Éclat')}` : `Recruter · ${plural(v.recruitCost, 'Éclat')}`,
          'sy-act', r, () => { if (choisie) client.act('recruter', { slot: choisie.slot }); }, 'recruter'),
        action(`Éveiller un Gardien · ${plural(v.sacrificeCost, 'recrue')}`, 'sy-act sy-act--calme', whyAwaken(v), () => { eveil = true; rerender(); }, 'eveiller'),
        action('Finir le tour', 'sy-act sy-act--fin', why ?? (v.rolled ? null : 'Lance d’abord les dés.'), () => client.act('finir', {}), 'finir'),
      );
      if (v.replays > 0) d.append(el('span', 'sy-sous', `Chêne ancien : ${plural(v.replays, 'tour bonus', 'tours bonus')} à suivre.`));
    } else if (v.winners) {
      d.append(el('p', 'sy-attente', victoire(v, v.winners[0]!)));
    } else {
      d.append(el('p', 'sy-attente', `${client.nameOf(v.turn)} joue…`));
    }
    const lignes = el('div', 'sy-lignes');
    lignes.setAttribute('role', 'log');
    lignes.setAttribute('aria-live', 'polite');
    lignes.setAttribute('aria-label', 'Chronique');
    for (const l of v.log) lignes.append(el('span', '', say(l)));
    d.append(el('b', 'sy-chron', 'Chronique'), lignes);
    return d;
  }

  /** Écran plein cadre (au-dessus de tout le plateau) : barre de titre, puis le contenu. */
  function plein(cls: string, aria: string, sous: string): HTMLElement {
    const d = el('div', `sy-plein ${cls}`);
    d.setAttribute('role', 'dialog');
    d.setAttribute('aria-modal', 'true');
    d.setAttribute('aria-label', aria);
    const bar = el('div', 'sy-bar');
    bar.append(el('span', 'sy-logo', 'Sylve'), el('span', 'sy-qui', sous));
    d.append(bar);
    return d;
  }
  /** Pied d'un écran plein : résumé, sous-titre, boutons. */
  function pied(titre: string, sous: string, ...bs: HTMLElement[]): HTMLElement {
    const p = el('div', 'sy-pied');
    const t = el('div', 'sy-pied-txt');
    t.append(el('b', '', titre), el('span', '', sous));
    p.append(t, ...bs);
    return p;
  }
  /** Carte cliquable (recrue ou Gardien en jeu), marquée quand elle est choisie. */
  function tuile(c: Owned, on: boolean, tag: string, verbe: string, onclick: () => void): HTMLButtonElement {
    const b = btn('', `sy-tuile${on ? ' sy-tuile--on' : ''}`, onclick);
    b.dataset.uid = String(c.uid);
    b.dataset.focus = `uid-${c.uid}`;
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', `${verbe} ${label(c.card)}`);
    const m = mini(c.card);
    const r = REC[c.card];
    if (r) m.querySelector('.sy-mband')?.prepend(el('b', 'sy-mnum', String(r.n)));
    b.append(m);
    if (on) b.append(el('span', 'sy-tuile-tag', tag));
    return b;
  }
  /** Grille de tuiles, resserrée quand elle ne tiendrait pas ; au-delà, elle défile dans l'écran (le pied reste cliquable). */
  const tuiles = (serre: boolean): HTMLElement => el('div', serre ? 'sy-tuiles sy-tuiles--serre' : 'sy-tuiles');

  /** Écran d'éveil (maquette SylveInvoquer) : Gardien de la main, puis exactement sacrificeCost recrues. */
  function renderEveil(v: View): HTMLElement {
    const me = v.players[v.me] ?? EMPTY;
    const cost = v.sacrificeCost;
    const d = plein('sy-eveil-ecran', 'Éveiller un Gardien', `${v.onlyActive ? 'Ton tour bonus' : 'Ton tour'} · Éveiller un Gardien`);
    const corps = el('div', 'sy-plein-corps');
    const g = el('div', 'sy-eveil-g');
    const rang = el('div', 'sy-eveil-rang');
    for (const id of v.main) {
      const n = GAR[id]?.n;
      const b = btn('', `sy-gcarte${garde === id ? ' sy-gcarte--on' : ''}`, () => { garde = id; rerender(); });
      b.dataset.gardien = id;
      b.dataset.focus = `g-${id}`;
      b.setAttribute('aria-pressed', String(garde === id));
      b.setAttribute('aria-label', `Éveiller ${label(id)}`);
      b.append(el('span', n ? 'sy-gpill' : 'sy-gpill sy-gpill--aura', n ? String(n) : 'Aura'), feuille(52), el('b', '', nom(id)),
        el('span', '', `${n ? `Gardien actif · sur ton lancer de ${n}` : 'Gardien passif'} · ${texte(id)}`));
      rang.append(b);
    }
    g.append(el('b', 'sy-h', '1. Quel Gardien éveiller ?'), rang);
    const s = el('div', 'sy-eveil-s');
    const grille = tuiles(me.recrues.length > 28);
    for (const c of me.recrues) {
      const on = sacs.includes(c.uid);
      grille.append(tuile(c, on, REC[c.card]?.type === 'apprenti' ? 'Sacrifié' : 'Sacrifiée', on ? 'Garder' : 'Sacrifier', () => {
        sacs = on ? sacs.filter((u) => u !== c.uid) : [...sacs, c.uid];
        rerender();
      }));
    }
    s.append(el('b', 'sy-h', `2. Sacrifie ${plural(cost, 'recrue')}`),
      el('span', 'sy-sous', `${sacs.length} sur ${cost} choisie${sacs.length > 1 ? 's' : ''}. N’importe quelle combinaison ; ton Foyer ne peut jamais être sacrifié.`), grille);
    corps.append(g, s);
    const why = !garde ? 'Choisis le Gardien à éveiller.'
      : sacs.length !== cost ? `Choisis exactement ${plural(cost, 'recrue')} à sacrifier (${sacs.length} choisie${sacs.length > 1 ? 's' : ''}).` : null;
    const noms = sacs.map((u) => nom(me.recrues.find((c) => c.uid === u)?.card ?? ''));
    const gs = me.gardiens.length + 1;
    const ok = action('Éveiller', 'sy-act sy-act--grand', why, () => client.act('eveiller', { gardien: garde, sacrifices: sacs }), 'eveil-ok');
    const annuler = btn('Annuler', 'sy-act sy-act--calme sy-act--grand', () => { eveil = false; rerender(); });
    annuler.dataset.focus = 'eveil-retour';
    d.append(corps, pied(`Sacrifier ${noms.length ? liste(noms) : '…'} pour éveiller ${garde ? nom(garde) : '…'}`,
      why ?? `Tu auras ${gs} Gardien${gs > 1 ? 's' : ''} éveillé${gs > 1 ? 's' : ''} sur 3, et ${plural(me.eclats, 'Éclat')} sur 10.`, ok, annuler));
    return d;
  }

  /** Choix de cartes demandé par un effet : recrues adverses (1 à n), une de mes recrues, ou un Gardien éveillé. */
  function renderCibles(v: View, need: Extract<Need, { k: 'recrues' | 'propre' | 'gardien' }>): HTMLElement {
    const cur = v.queue[0];
    const titre = cur ? nom(cur.card) : 'Choix';
    const d = plein('sy-cibles', `${titre} : ${CONSIGNES[need.k](need)}`, `${titre} · ton choix`);
    const corps = el('div', 'sy-plein-corps sy-cibles-corps');
    const tete = el('div', 'sy-cibles-tete');
    tete.append(el('b', 'sy-h', titre));
    if (cur) tete.append(el('span', 'sy-sous', texte(cur.card)));
    tete.append(el('span', 'sy-choix-consigne', CONSIGNES[need.k](need)));
    const groupes: [string, Owned[]][] = need.k === 'propre'
      ? [[v.me, (v.players[v.me] ?? EMPTY).recrues.filter((c) => matches(c.card, need.what))]]
      : need.of.map((p) => [p, (v.players[p] ?? EMPTY)[need.k === 'gardien' ? 'gardiens' : 'recrues']]);
    // hauteur à pleine taille : en-tête de groupe ~50 px + rangées de 11 tuiles de 86 px, pour ~400 px utiles
    const zone = tuiles(groupes.reduce((h, [, cs]) => h + 50 + Math.ceil(cs.length / 11) * 86, 0) > 400);
    for (const [p, cs] of groupes) {
      const gr = el('div', 'sy-groupe');
      gr.append(el('b', 'sy-groupe-nom', p === v.me ? 'Tes recrues' : client.nameOf(p)));
      for (const c of cs) {
        const on = picks.includes(c.uid);
        gr.append(need.k === 'recrues'
          ? tuile(c, on, 'Choisie', on ? 'Retirer' : 'Choisir', () => { picks = on ? picks.filter((u) => u !== c.uid) : [...picks, c.uid]; rerender(); })
          : tuile(c, false, '', 'Choisir', () => choisir(c.uid)));
      }
      zone.append(gr);
    }
    corps.append(tete, zone);
    d.append(corps);
    if (need.k === 'recrues') {
      const noms = picks.map((u) => nom(groupes.flatMap(([, cs]) => cs).find((c) => c.uid === u)?.card ?? ''));
      const why = picks.length < 1 ? 'Choisis au moins une recrue.' : picks.length > need.n ? `Pas plus de ${plural(need.n, 'recrue')}.` : null;
      d.append(pied(noms.length ? `Ton choix : ${liste(noms)}` : 'Aucune recrue choisie', why ?? `De 1 à ${plural(need.n, 'recrue')}.`,
        action('Valider', 'sy-act sy-act--grand', why, () => choisir(picks), 'cibles-ok')));
    }
    return d;
  }

  /** Fin de partie : vainqueur par pseudo, puis Gardiens éveillés et Éclats de chacun. */
  function renderFin(v: View, w: string): HTMLElement {
    const d = el('div', 'sy-plein sy-fin');
    d.setAttribute('role', 'dialog');
    d.setAttribute('aria-modal', 'true');
    d.setAttribute('aria-label', 'Fin de la partie');
    const boite = el('div', 'sy-fin-boite');
    boite.append(feuille(56), el('b', 'sy-fin-titre', victoire(v, w)), el('span', 'sy-sous', '3 Gardiens éveillés et 10 Éclats.'));
    const ol = el('ol');
    for (const p of [w, ...v.seats.filter((x) => x !== w)]) {
      const pl = v.players[p] ?? EMPTY;
      const li = el('li', p === w ? 'sy-gagnant' : '');
      const t = el('div', 'sy-fin-tete');
      const e = el('span', 'sy-ecl', plural(pl.eclats, 'Éclat'));
      e.prepend(eclat(16));
      t.append(el('b', '', p === v.me ? `${client.nameOf(p)} (toi)` : client.nameOf(p)), e);
      const gs = el('div', 'sy-fin-g');
      gs.append(...(pl.gardiens.length ? pl.gardiens.map((c) => chip(c.card, true)) : [el('span', 'sy-sous', 'Aucun Gardien éveillé')]));
      li.append(t, gs);
      ol.append(li);
    }
    const voir = btn('Voir le plateau', 'sy-act sy-act--calme', () => { finCachee = true; rerender(); });
    voir.dataset.focus = 'fin-voir';
    boite.append(ol, voir);
    d.append(boite);
    return d;
  }

  function render(pv: PV): void {
    const v = pv.view;
    if (sel && v.clairiere[sel.slot] !== sel.card) sel = null;
    if (whyRecruit(v)) sel = null;
    if (whyAwaken(v)) eveil = false;
    if (!eveil) { garde = null; sacs = []; }
    if (garde && !v.main.includes(garde)) garde = null;
    sacs = sacs.filter((u) => (v.players[v.me] ?? EMPTY).recrues.some((c) => c.uid === u));
    const need = v.pending?.who === v.me ? v.pending.need : null;
    if (need?.k !== 'recrues') picks = [];
    else picks = picks.filter((u) => need.of.some((p) => (v.players[p] ?? EMPTY).recrues.some((c) => c.uid === u)));
    const total = v.dice ? v.dice[0] + v.dice[1] : null;
    const active = document.activeElement as HTMLElement | null;
    const fk = active && stage.contains(active) ? active.dataset?.focus : undefined;

    const page = el('div', 'sy-ecran');
    const bar = el('div', 'sy-bar');
    bar.append(el('span', 'sy-logo', 'Sylve'),
      el('span', 'sy-qui', v.winners ? victoire(v, v.winners[0]!) : v.turn === v.me ? 'Ton tour' : `Tour de ${client.nameOf(v.turn)}`),
      el('span', 'sy-but', 'Victoire : 3 Gardiens éveillés et 10 Éclats'));
    const advs = el('div', v.seats.length > 4 ? 'sy-advs sy-advs--serre' : 'sy-advs');
    const i = v.seats.indexOf(v.me);
    for (const p of [...v.seats.slice(i + 1), ...v.seats.slice(0, Math.max(i, 0))]) advs.append(renderAdv(v, p, total));
    if (!v.winners) finCachee = false;
    if (v.winners && finCachee) {
      const r = btn('Résultats', 'sy-act sy-act--calme sy-resultats', () => { finCachee = false; rerender(); });
      r.dataset.focus = 'fin-resultats';
      bar.append(r);
    }
    page.append(bar, advs, renderClairiere(v), renderDes(v), renderBosquet(v, total), renderTour(v));
    const plein = v.winners?.[0] !== undefined ? (finCachee ? null : renderFin(v, v.winners[0]))
      : need && (need.k === 'recrues' || need.k === 'propre' || need.k === 'gardien') ? renderCibles(v, need)
      : eveil ? renderEveil(v) : null;
    if (plein) {
      for (const c of page.children) c.setAttribute('inert', ''); // ni Tab ni clic sous l'écran plein
      page.append(plein);
    }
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
