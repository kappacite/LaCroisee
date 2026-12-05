// Interface « Caravane » : transcription du canevas de direction artistique (écrans 1366×768, mis à l'échelle de la fenêtre).
// Hors du lot typé (DOM) ; couvert par main.test.ts.
import '@webgames/sdk/theme.css';
import './style.css';
import { connect, type GameClient } from '@webgames/sdk/client';
import type { View } from '../src/rules.ts';
import {
  cardName, lanternAllowed, lanternOptions, passTargets, playable, sameCard, suitName, trickWinner, type Card, type Contract, type Lantern, type LanternPos, type Seat, type Trick,
} from '../src/core.ts';
import { MISSIONS, REGIONS, regionOf, ruleLabel, type Mission, type Rule } from '../src/missions.ts';
import { SEATS, carte, chefSvg, contrat, el, feuSvg, lanterneSvg, sceau, svg } from './art.ts';

type PV = Parameters<Parameters<GameClient<View>['onView']>[0]>[0];
const W = 1366;
const H = 768;
const plural = (k: number, s: string): string => `${k} ${s}${k > 1 ? 's' : ''}`;
const has = (m: Mission, k: Rule['k']): boolean => m.rules.some((r) => r.k === k);

function btn(text: string, cls: string, onclick?: () => void): HTMLButtonElement {
  const b = el('button', cls, text);
  b.type = 'button';
  if (onclick) b.onclick = onclick;
  return b;
}
const at = <T extends HTMLElement>(e: T, css: string): T => { e.style.cssText += css; return e; };
const focusKey = <T extends HTMLElement>(e: T, k: string): T => { e.dataset.focus = k; return e; };

/** Positions des 50 étapes sur la carte (serpentin, une rangée de 10 par région). */
const ROUTE = Array.from({ length: 50 }, (_, i) => {
  const row = Math.floor(i / 10);
  const k = i % 10;
  const col = row % 2 === 0 ? k : 9 - k;
  return { x: 60 + col * 86, y: 110 + row * 128 + (k % 2 ? 10 : -6) };
});
const chemin = (pts: { x: number; y: number }[]): string => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ');

export function mount(root: HTMLElement, client: GameClient<View>): void {
  root.classList.add('cv');
  const stage = el('div', 'cv-stage');
  root.replaceChildren(stage);
  const fit = (): void => {
    const w = root.clientWidth || window.innerWidth || W;
    const h = root.clientHeight || window.innerHeight || H;
    stage.style.setProperty('--s', String(Math.min(w / W, h / H)));
  };
  fit();
  if (typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(root);
  window.addEventListener('resize', fit);

  // État local de l'interface (jamais d'information cachée : tout vient de la vue).
  let last: PV | null = null;
  let routeSel: number | null = null;
  let confirmEnd = false;
  let cede: Card | null = null;
  let jeu: { card: Card; fantome: boolean } | null = null; // carte choisie pour « Jouer »
  let lant: { open: boolean; card: Card | null; pos: LanternPos | null } = { open: false, card: null, pos: null };
  let revoir = false;
  let relance: number | null = null; // étape à relancer dès le retour sur la route (Retenter / Étape suivante)
  let pliKey = '';
  let error = '';
  let errTimer: ReturnType<typeof setTimeout> | undefined;
  const rerender = (): void => { if (last) render(last); };

  /** Chaîne des règles (« @{id} », « Fantôme ») → texte avec les pseudos ; toujours affichée par textContent. */
  // Une seule passe : un joueur dont le pseudo est « Fantôme » n'est pas renommé. Majuscule en début de phrase seulement.
  const say = (s: string): string => s.replace(/@\{([^}]*)\}|\bFantôme\b/g, (_, id: string | undefined, at: number) =>
    (id !== undefined ? client.nameOf(id) : /(^|[·.]\s*)$/.test(s.slice(0, at)) ? 'Voyageur fantôme' : 'voyageur fantôme'));
  const nom = (s: Seat): string => (s === 'fantome' ? 'Voyageur fantôme' : client.nameOf(s));
  const humans = (v: View): string[] => (v.seats.length ? v.seats.filter((s) => s !== 'fantome') : client.players.map((p) => p.id));
  const mission = (v: View): Mission => MISSIONS[(v.mission ?? 1) - 1]!;

  function pill(v: View, s: Seat, me: string, cls = 'cv-pill'): HTMLElement {
    if (s === 'fantome') return el('span', `${cls} cv-pill--fantome`, '◌ Voyageur fantôme');
    const st = SEATS[humans(v).indexOf(s) % SEATS.length];
    const p = el('span', cls, `${st?.shape ?? '•'} ${client.nameOf(s)}${s === me ? ' (toi)' : ''}`);
    if (st) { p.style.color = st.color; p.style.background = st.bg; }
    return p;
  }
  function chefBadge(text: string): HTMLElement {
    const b = el('span', 'cv-chef');
    b.title = 'Chef de caravane';
    b.append(chefSvg(18), text);
    return b;
  }
  function screen(cls: string): HTMLElement { return el('div', `cv-screen ${cls}`); }
  function head(v: View, badge: string, extra = ''): HTMLElement {
    const h = el('header', 'cv-head');
    const n = v.mission ?? 1;
    h.append(el('span', 'cv-head-t', regionOf(n)), el('span', 'cv-muted', `Étape ${n} · tentative ${v.attempts[String(n)] ?? 1}`), el('span', 'cv-badge', badge));
    if (extra) h.append(el('span', 'cv-muted', extra));
    return h;
  }
  function section(title: string, cls = ''): HTMLElement {
    const s = el('section', `cv-sec ${cls}`);
    s.append(el('div', 'cv-sec-t', title));
    return s;
  }
  function handFan(v: View, w: number, step: number): HTMLElement {
    const row = el('div', 'cv-main');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Ta main');
    const n = v.hand.length;
    v.hand.forEach((c, k) => {
      const card = at(carte(c, w), `left:${160 + k * step}px;transform:rotate(${((k - (n - 1) / 2) * 1.6).toFixed(1)}deg)`);
      row.append(card);
    });
    return row;
  }
  function etapeSec(v: View): HTMLElement {
    const m = mission(v);
    const s = section(`Étape ${m.n}`);
    s.append(el('div', 'cv-sec-l', `${plural(m.contracts, 'contrat')}${m.tokens.length ? ` · sceaux ${m.tokens.join(', ')}` : ''}`));
    for (const r of m.rules) s.append(el('div', 'cv-sec-s', say(ruleLabel(r))));
    if (v.souffrant) s.append(el('div', 'cv-sec-l', `Voyageur souffrant : ${nom(v.souffrant)}`));
    if (v.porteur) s.append(el('div', 'cv-sec-l', `Premier et dernier pli : ${nom(v.porteur)}`));
    return s;
  }
  /** Rôle désigné par le chef, rappelé sur le siège. */
  const roles = (v: View, s: Seat): string[] =>
    [...(s === v.souffrant ? ['souffrant, ne remporte aucun pli'] : []), ...(s === v.porteur ? ['premier et dernier pli'] : [])];
  function alertBox(): HTMLElement | null {
    if (!error) return null;
    const a = el('div', 'wg-toast cv-toast', error);
    a.setAttribute('role', 'alert');
    return a;
  }
  function showError(msg: string): void {
    error = say(msg);
    clearTimeout(errTimer);
    errTimer = setTimeout(() => { error = ''; rerender(); }, 4000);
    rerender();
  }

  // --- route -----------------------------------------------------------------------------------
  function renderRoute(v: View, me: string): HTMLElement {
    const page = screen('cv-route');
    const cur = v.unlocked.find((n) => !v.won.includes(n)) ?? 50;
    const sel = routeSel ?? cur;
    const h = el('header', 'cv-head');
    const tries = Object.values(v.attempts).reduce((t, k) => t + k, 0);
    const team = el('span', 'cv-row');
    for (const p of humans(v)) team.append(pill(v, p, me, 'cv-pill cv-pill--s'));
    h.append(el('span', 'cv-head-t cv-head-t--xl', 'Caravane'), el('span', 'cv-muted', 'La route des 50 étapes'),
      el('span', 'cv-muted cv-push', `${plural(v.won.length, 'étape')} franchie${v.won.length > 1 ? 's' : ''} · ${plural(tries, 'tentative')} au total`), team);

    const map = el('div', 'cv-carte-route');
    map.append(svg('0 0 890 684', `<path d="M0 140 C200 110 360 150 560 120 C700 100 800 130 890 110 V0 H0Z" fill="#1F1838" opacity=".5"/>
<path d="M0 300 C180 270 330 320 520 290 C690 262 800 300 890 280" fill="none" stroke="#C98A4A" stroke-opacity=".18" stroke-width="40"/>
<path d="M0 560 C220 520 380 580 600 540 C740 516 820 540 890 530" fill="none" stroke="#E0A060" stroke-opacity=".16" stroke-width="60"/>
<path d="${chemin(ROUTE)}" fill="none" stroke="#F3E4C2" stroke-opacity=".35" stroke-width="3" stroke-dasharray="2 7" stroke-linecap="round"/>
<path d="${chemin(ROUTE.slice(0, cur))}" fill="none" stroke="#F4B04A" stroke-width="3" stroke-linecap="round"/>`, { width: '890', height: '684', class: 'cv-abs' }));
    REGIONS.forEach((r, i) => {
      const d = at(el('div', 'cv-region'), `top:${54 + i * 128}px`);
      d.append(el('span', 'cv-region-n', r), el('span', 'cv-muted cv-small', `Étapes ${i * 10 + 1} à ${i * 10 + 10}`));
      map.append(d);
    });
    ROUTE.forEach((p, i) => {
      const n = i + 1;
      const st = v.won.includes(n) ? 'fait' : v.unlocked.includes(n) ? 'cours' : 'avenir';
      const b = btn(String(n), `cv-etape is-${st}${n === sel ? ' is-sel' : ''}`, () => { routeSel = n; confirmEnd = false; rerender(); });
      b.style.cssText = `left:${p.x}px;top:${p.y}px`;
      b.dataset.etape = String(n);
      b.dataset.focus = `e${n}`;
      b.setAttribute('aria-pressed', String(n === sel));
      b.setAttribute('aria-label', `Étape ${n}${st === 'fait' ? ', franchie' : st === 'cours' ? ', en cours' : ', à venir'}`);
      map.append(b);
    });
    const leg = el('div', 'cv-legende');
    leg.append(el('span', '', '● franchie'), el('span', '', '◎ en cours'), el('span', 'cv-muted', '○ à venir'));
    map.append(leg);

    const m = MISSIONS[sel - 1]!;
    const aside = el('aside', 'cv-detail');
    const t = el('div');
    t.append(el('div', 'cv-or cv-semi', regionOf(sel)), el('h2', 'cv-h2', `Étape ${sel}`));
    const k = el('div', 'cv-row');
    k.append(el('span', 'cv-big', String(m.contracts)), el('span', '', `contrat${m.contracts > 1 ? 's' : ''} à livrer`));
    aside.append(t, k);
    if (m.tokens.length) {
      const s = el('div', 'cv-row cv-wrap');
      for (const tok of m.tokens) s.append(sceau(tok, 34));
      aside.append(s);
    }
    const regle = el('div', 'cv-regle');
    const lines = m.rules.map((r) => say(ruleLabel(r)));
    if (m.tokens.length) lines.unshift('Les sceaux imposent l’ordre des livraisons.');
    for (const l of lines.length ? lines : ['Aucune règle particulière.']) regle.append(el('div', '', l));
    const stats = el('div', 'cv-stats');
    const stat = (label: string, value: string, cls: string): HTMLElement => {
      const d = el('div', 'cv-stat');
      d.append(el('div', 'cv-muted cv-small', label), el('div', cls, value));
      return d;
    };
    const essais = v.attempts[String(sel)] ?? 0;
    stats.append(stat('Tentatives', essais ? String(essais) : '—', 'cv-stat-n'), stat('Feu de détresse', has(m, 'sansFeu') ? 'Interdit' : 'Autorisé', 'cv-stat-f'));
    const locked = !v.unlocked.includes(sel);
    const go = focusKey(btn(locked ? `Franchis d’abord l’étape ${sel - 1}` : v.won.includes(sel) ? 'Rejouer cette étape' : 'Partir', 'cv-btn-or cv-btn-l', () => { if (!locked) client.act('partir', { mission: sel }); }), 'partir');
    go.dataset.partir = '';
    go.disabled = locked;
    const end = focusKey(btn(confirmEnd ? 'Confirmer la fin de la campagne' : 'Terminer la campagne', 'cv-btn-ghost', () => {
      if (!confirmEnd) { confirmEnd = true; rerender(); return; }
      client.act('terminer', {});
    }), 'terminer');
    end.dataset.terminer = '';
    aside.append(regle, stats, go, el('div', 'cv-muted cv-small cv-center', 'Le chef de caravane sera celui qui reçoit l’Étoile 4.'), end);
    page.append(h, map, aside);
    return page;
  }

  // --- désignation -----------------------------------------------------------------------------
  function renderDesignation(v: View, me: string): HTMLElement {
    const page = screen('cv-table');
    const m = mission(v);
    const role = has(m, 'souffrant') && v.souffrant === null ? 'souffrant' : 'porteur';
    const chef = v.chef!;
    const rule = m.rules.find((r) => r.k === (role === 'souffrant' ? 'souffrant' : 'premierEtDernier'))!;
    const what = role === 'souffrant' ? 'le voyageur souffrant' : 'le voyageur du premier et du dernier pli';
    const top = el('div', 'cv-titres');
    top.append(el('div', 'cv-titre', me === chef ? `Désigne ${what}` : 'Le chef désigne…'), el('div', 'cv-muted cv-sous', say(ruleLabel(rule))));
    const box = el('div', 'cv-designe');
    box.setAttribute('aria-live', 'polite');
    if (me === chef) {
      const list = el('div', 'cv-row cv-wrap cv-center-row');
      for (const s of v.seats.filter((x) => role !== 'souffrant' || x !== chef)) {
        const b = btn('', 'cv-choix', () => client.act('designer', { role, seat: s }));
        b.append(pill(v, s, me, 'cv-pill cv-pill--l'));
        b.setAttribute('aria-label', `Désigner ${nom(s)}${s === me ? ' (toi)' : ''}`);
        list.append(b);
      }
      box.append(list);
    } else {
      const line = el('div', 'cv-row cv-center-row');
      line.append(pill(v, chef, me, 'cv-pill cv-pill--l'), el('span', '', `choisit ${what}.`));
      box.append(line);
    }
    const moi = el('div', 'cv-moi');
    moi.append(pill(v, me, me, 'cv-pill cv-pill--l'));
    if (me === chef) moi.append(chefBadge('chef de caravane, tu tiens l’Étoile 4'));
    const aside = el('aside', 'cv-aside');
    aside.append(etapeSec(v));
    page.append(head(v, 'Désignation'), top, box, moi, handFan(v, 100, 66), aside);
    return page;
  }

  // --- répartition -----------------------------------------------------------------------------
  function renderRepartition(v: View, me: string): HTMLElement {
    const page = screen('cv-table');
    const m = mission(v);
    const decide = has(m, 'chefDecide');
    const d = v.draft ?? { turn: null, offer: null, answers: {} };
    const chef = v.chef!;
    const canTake = (s: Seat): boolean => s !== v.souffrant && !(has(m, 'chefSansRien') && s === chef);
    const free = v.contracts.filter((k) => k.owner === null).length;
    const offer = d.offer === null ? null : (v.contracts[d.offer] ?? null);
    const myPick = !decide && (d.turn === me || (d.turn === 'fantome' && me === chef));
    const canPropose = decide && me === chef && d.offer === null;

    let titre: string;
    let sous: string;
    if (decide) {
      titre = offer ? `Qui peut livrer ${cardName(offer.card)} ?` : me === chef ? 'Propose un contrat' : 'Le chef propose un contrat';
      sous = `Le chef répartit les contrats après un oui ou non de chacun · ${plural(free, 'contrat')} à répartir.`;
    } else {
      titre = d.turn === me ? 'Choisis un contrat' : d.turn === 'fantome' ? (me === chef ? 'Choisis pour le voyageur fantôme' : 'Le chef choisit pour le voyageur fantôme') : `Au tour de ${d.turn ? nom(d.turn) : '…'}`;
      sous = `Le chef choisit en premier, puis chacun à son tour · ${plural(free, 'contrat')} à répartir.`;
    }
    const top = el('div', 'cv-titres');
    const tt = el('div', 'cv-titre', titre);
    tt.setAttribute('aria-live', 'polite');
    top.append(tt, el('div', 'cv-muted cv-sous', sous));

    // Le tapis et ses contrats.
    const n = v.contracts.length;
    const k = n <= 4 ? 1.6 : n <= 6 ? Math.min(1.3, (516 - (n - 1) * 8) / (n * 72)) : 0.9;
    const row = el('div', `cv-contrats${n > 6 ? ' is-2' : ''}`);
    row.style.setProperty('--k', String(k));
    v.contracts.forEach((c, i) => {
      const col = el('div', 'cv-contrat-col');
      const clickable = c.owner === null && (myPick || canPropose);
      const b = btn('', `cv-contrat-b${clickable ? ' is-on' : ''}${d.offer === i ? ' is-offre' : ''}`, () => {
        if (!clickable) return;
        if (canPropose) client.act('proposer', { contract: i });
        else client.act('prendre', d.turn === 'fantome' ? { contract: i, pourFantome: true } : { contract: i });
      });
      b.disabled = !clickable;
      b.dataset.contrat = String(i);
      b.dataset.focus = `k${i}`;
      const what = `${cardName(c.card)}${c.token ? `, sceau ${c.token}` : ''}`;
      b.setAttribute('aria-label', c.owner !== null ? `Contrat ${what}, pris par ${nom(c.owner)}` : canPropose ? `Proposer le contrat ${what}` : d.turn === 'fantome' && myPick ? `Prendre le contrat ${what} pour le voyageur fantôme` : `Prendre le contrat ${what}`);
      const inner = el('div', 'cv-contrat-z');
      inner.append(contrat(c, nom));
      b.append(inner);
      col.append(b, c.owner !== null ? pill(v, c.owner, me, 'cv-pill cv-pill--s') : el('span', 'cv-pill cv-pill--s cv-pill--libre', d.offer === i ? 'proposé' : 'libre'));
      row.append(col);
    });

    // Les voyageurs autour du tapis.
    const seats = v.seats;
    const mi = seats.indexOf(me);
    const others = seats.map((_, j) => seats[(mi + 1 + j) % seats.length]!).filter((s) => s !== me);
    const SLOTS: Record<number, string[]> = { 1: ['t'], 2: ['l', 'r'], 3: ['l', 't', 'r'], 4: ['l', 'tl', 'tr', 'r'] };
    const taken = (s: Seat): number => v.contracts.filter((c) => c.owner === s).length;
    const sub = (s: Seat): string => {
      if (!canTake(s)) return s === v.souffrant ? 'souffrant, ne prend rien' : 'ne prend aucun contrat';
      if (decide && offer && s in d.answers) return d.answers[s] === null ? 'réfléchit…' : d.answers[s] ? 'peut le livrer' : 'ne peut pas';
      if (!decide && d.turn === s) return 'choisit…';
      return taken(s) ? plural(taken(s), 'contrat') : 'aucun contrat';
    };
    others.forEach((s, j) => {
      const box = el('div', `cv-voisin is-${SLOTS[others.length]?.[j] ?? 't'}`);
      const p = el('div', 'cv-row');
      p.append(pill(v, s, me, 'cv-pill cv-pill--l'));
      if (s === chef) p.append(chefBadge('chef'));
      box.append(p, el('span', 'cv-muted cv-small', sub(s)));
      page.append(box);
    });
    const moi = el('div', 'cv-moi');
    moi.append(pill(v, me, me, 'cv-pill cv-pill--l'));
    if (me === chef) moi.append(chefBadge('chef de caravane, tu tiens l’Étoile 4'));
    else moi.append(el('span', 'cv-muted cv-small', sub(me)));

    // Colonne de droite.
    const aside = el('aside', 'cv-aside');
    aside.append(etapeSec(v));
    if (decide) {
      const s = section('Décision du chef');
      s.setAttribute('aria-live', 'polite');
      if (!offer) s.append(el('div', 'cv-sec-s', me === chef ? 'Clique un contrat pour le proposer à la caravane.' : `${nom(chef)} choisit un contrat à proposer.`));
      else {
        s.append(el('div', 'cv-sec-l', `Contrat proposé : ${cardName(offer.card)}`));
        for (const [p, a] of Object.entries(d.answers)) {
          const r = el('div', 'cv-tour');
          r.append(pill(v, p, me, 'cv-pill cv-pill--s'), el('span', 'cv-push cv-muted', a === null ? 'en attente' : a ? 'Oui' : 'Non'));
          s.append(r);
        }
        if (me in d.answers && d.answers[me] === null) {
          const bs = el('div', 'cv-row');
          bs.append(focusKey(btn('Oui, je peux', 'cv-btn-or cv-grow', () => client.act('repondre', { oui: true })), 'oui'), focusKey(btn('Non', 'cv-btn-ghost cv-grow', () => client.act('repondre', { oui: false })), 'non'));
          s.append(bs);
        } else if (me === chef && Object.values(d.answers).some((a) => a === null)) s.append(el('div', 'cv-sec-s', 'En attente des réponses…'));
        else if (me === chef) {
          for (const x of seats.filter(canTake)) s.append(focusKey(btn(`Attribuer à ${nom(x)}${x === me ? ' (toi)' : ''}`, 'cv-btn-ghost cv-btn-s', () => client.act('attribuer', { contract: d.offer, seat: x })), `a${x}`));
        } else s.append(el('div', 'cv-sec-s', `${nom(chef)} attribue le contrat.`));
      }
      aside.append(s);
    } else {
      const s = section('Ordre de choix');
      const ci = seats.indexOf(chef);
      for (const x of seats.map((_, j) => seats[(ci + j) % seats.length]!).filter(canTake)) {
        const r = el('div', `cv-tour${d.turn === x ? ' is-on' : ''}`);
        r.append(pill(v, x, me, 'cv-pill cv-pill--s'), el('span', 'cv-push cv-muted', d.turn === x ? 'choisit…' : taken(x) ? plural(taken(x), 'contrat') : ''));
        s.append(r);
      }
      aside.append(s);
    }
    aside.append(feuPanel(v, me));
    page.append(head(v, 'Répartition des contrats'), top, el('div', 'cv-tapis cv-tapis--rep'), row, moi, handFan(v, 100, 66), aside);
    return page;
  }

  // --- feu de détresse (hébergé par la répartition et par l'écran de pli) -----------------------
  function feuPanel(v: View, me: string): HTMLElement {
    const s = el('section', 'cv-sec cv-feu');
    s.dataset.feu = '';
    const t = el('div', 'cv-row');
    t.append(feuSvg(26), el('span', 'cv-feu-t', 'Feu de détresse'));
    s.append(t);
    const live = el('div', 'cv-sec-s');
    live.setAttribute('aria-live', 'polite');
    const hs = humans(v);
    const d = v.distress;
    const n = hs.length;
    if (has(mission(v), 'sansFeu')) {
      live.textContent = 'Feu de détresse interdit à cette étape.';
      s.append(live);
      return s;
    }
    if (!d) {
      live.textContent = 'Avant le premier pli, si tout le monde est d’accord : chacun passe une carte (jamais une étoile) à son voisin. Coûte une tentative.';
      s.append(live);
      if (v.phase === 'repartition') {
        const b = btn('Proposer d’allumer le feu', 'cv-btn-feu');
        b.disabled = true;
        s.append(b, el('div', 'cv-sec-s', 'Possible une fois les contrats répartis.'));
      } else if (v.canDistress) {
        const to = passTargets(hs, 'gauche')[me];
        const from = passTargets(hs, 'droite')[me];
        const bs = el('div', 'cv-row');
        bs.append(
          focusKey(btn(`Vers la gauche${to ? ` · à ${nom(to)}` : ''}`, 'cv-btn-feu cv-grow', () => client.act('feu', { dir: 'gauche' })), 'feuG'),
          focusKey(btn(`Vers la droite${from ? ` · à ${nom(from)}` : ''}`, 'cv-btn-feu cv-grow', () => client.act('feu', { dir: 'droite' })), 'feuD'),
        );
        s.append(bs);
      }
      return s;
    }
    const to = passTargets(hs, d.dir)[me];
    const sens = `vers la ${d.dir}${to ? ` (tu donnes à ${nom(to)})` : ''}`;
    if (d.done) {
      live.textContent = `Feu allumé ${sens} : chacun a reçu la carte de son voisin.`;
      s.append(live);
    } else if (d.accepted.length < n) {
      const prop = d.accepted[0];
      live.textContent = `${prop ? nom(prop) : 'Un voyageur'} propose d’allumer le feu ${sens}. ${d.accepted.length} sur ${n} d’accord.`;
      s.append(live);
      if (!d.accepted.includes(me)) {
        const bs = el('div', 'cv-row');
        bs.append(focusKey(btn('Accepter', 'cv-btn-feu is-plein cv-grow', () => client.act('accepter', {})), 'accepter'), focusKey(btn('Refuser', 'cv-btn-feu cv-grow', () => client.act('refuser', {})), 'refuser'));
        s.append(bs);
      } else s.append(el('div', 'cv-sec-s', `En attente de : ${hs.filter((p) => !d.accepted.includes(p)).map(nom).join(', ')}.`));
    } else {
      live.textContent = `Feu allumé ${sens}. ${d.chosen.length} sur ${n} ont choisi.`;
      s.append(live);
      if (d.chosen.includes(me)) s.append(el('div', 'cv-sec-s', 'Tu as choisi ta carte.'));
      else {
        if (cede && !v.hand.some((c) => sameCard(c, cede!))) cede = null;
        s.append(el('div', 'cv-sec-s', 'Choisis la carte à céder (jamais une étoile) :'));
        const cards = el('div', 'cv-cede');
        v.hand.forEach((c, i) => {
          const star = c.s === 'etoile';
          const on = !!cede && sameCard(cede, c);
          const b = btn('', `cv-cede-b${on ? ' is-sel' : ''}`, () => { if (!star) { cede = c; rerender(); } });
          b.disabled = star;
          b.dataset.ceder = '';
          b.dataset.focus = `c${i}`;
          b.setAttribute('aria-pressed', String(on));
          b.setAttribute('aria-label', `${cardName(c)}${star ? ', une étoile ne se cède pas' : ''}`);
          b.append(carte(c, 40, { lueur: on }));
          cards.append(b);
        });
        const go = focusKey(btn(cede ? `Céder ${cardName(cede)}` : 'Choisis une carte', 'cv-btn-or', () => { if (cede) client.act('ceder', { card: cede }); }), 'ceder');
        go.disabled = !cede;
        s.append(cards, go);
      }
    }
    return s;
  }

  // --- pli ---------------------------------------------------------------------------------------
  type Slot = 'b' | 'l' | 't' | 'r' | 'tl' | 'tr';
  // Carte jouée devant chaque siège : [x, y, rotation] sur la scène.
  const POSE: Record<Slot, [number, number, number]> = { b: [498, 326, -2], l: [360, 254, -6], t: [498, 182, 2], r: [636, 254, 5], tl: [420, 182, -3], tr: [576, 182, 3] };
  function slots(v: View, me: string): Map<Seat, Slot> {
    const seats = v.seats;
    const mi = Math.max(0, seats.indexOf(me));
    const others = seats.map((_, j) => seats[(mi + 1 + j) % seats.length]!).filter((s) => s !== me);
    const m = new Map<Seat, Slot>([[me, 'b']]);
    // À deux, le fantôme s'assoit en face, l'autre voyageur à gauche.
    const order: Slot[] = others.includes('fantome') && others.length === 2 ? others.map((s) => (s === 'fantome' ? 't' : 'l'))
      : others.length === 1 ? ['t'] : others.length === 2 ? ['l', 'r'] : others.length === 3 ? ['l', 't', 'r'] : ['l', 'tl', 'tr', 'r'];
    others.forEach((s, j) => m.set(s, order[j] ?? 't'));
    return m;
  }
  const toPlayOf = (v: View): Seat | null => (v.trick ? v.seats[(v.seats.indexOf(v.trick.leader) + v.trick.plays.length) % v.seats.length]! : null);
  const SEAL_ORDER = ['1', '2', '3', '4', '5', '›', '››', '›››', '››››', 'Ω'];
  const sealRank = (k: Contract): number => (k.token ? SEAL_ORDER.indexOf(k.token) : 50);

  function mini(c: Contract, k: number, opts: { rompu?: boolean } = {}): HTMLElement {
    const w = at(el('div', 'cv-mini'), `width:${(72 * k).toFixed(0)}px;height:${(100 * k).toFixed(0)}px`);
    const z = el('div', 'cv-contrat-z');
    z.style.setProperty('--k', String(k));
    z.append(contrat(c, nom, opts));
    w.append(z);
    return w;
  }
  function contratsDe(v: View, s: Seat): HTMLElement {
    const ks = v.contracts.filter((c) => c.owner === s);
    const row = el('div', 'cv-row cv-contrats-siege');
    const k = ks.length <= 2 ? 1 : ks.length <= 4 ? 0.7 : 0.55;
    for (const c of ks) row.append(mini(c, k));
    return row;
  }
  function lanterneDe(l: Lantern & { played: boolean }): HTMLElement {
    const d = el('div', 'cv-row cv-lanterne-levee');
    // Carte jouée depuis : on ne prétend plus rien sur la main (« sa plus forte » ne serait plus vrai).
    const dit = l.played ? null : l.pos === 'haut' ? 'sa plus forte' : l.pos === 'bas' ? 'sa plus faible' : l.pos === 'milieu' ? 'sa seule' : null;
    d.append(el('div', 'cv-lanterne-t', l.played ? `Lanterne utilisée · ${cardName(l.card)}` : dit ? `Lanterne levée : ${dit} en ${suitName(l.card.s)}` : 'Lanterne voilée'));
    const c = el('div', 'cv-rel');
    const ico = lanterneSvg(l.played ? 'utilisee' : l.pos);
    ico.setAttribute('width', '22');
    ico.setAttribute('height', '34');
    ico.classList.add('cv-lanterne-ico');
    c.append(carte(l.card, 64), ico);
    d.append(c);
    return d;
  }
  function siege(v: View, s: Seat, slot: Slot, me: string, fant: { can: (c: Card) => boolean } | null): HTMLElement {
    const box = el('div', `cv-siege is-${slot}${s === 'fantome' ? ' is-fantome' : ''}`);
    box.dataset.siege = s;
    const id = el('div', 'cv-siege-id');
    const top = el('div', 'cv-row');
    top.append(pill(v, s, me, 'cv-pill cv-pill--l'));
    if (s === v.chef) top.append(chefBadge('chef'));
    const wins = v.wins[s] ?? 0;
    const parts: string[] = [];
    if (s === 'fantome') parts.push('guidé par le chef', plural(v.fantome?.piles.length ?? 0, 'pile'));
    else {
      const ls = v.lanterns[s];
      parts.push(plural(v.handCounts[s] ?? 0, 'carte'), !ls || ls === 'disponible' ? 'lanterne prête' : ls.played ? 'lanterne utilisée' : 'lanterne levée');
    }
    if (wins) parts.push(`${plural(wins, 'pli')} remporté${wins > 1 ? 's' : ''}`);
    if (v.trick?.leader === s && v.trick.plays.length) parts.push('a entamé');
    parts.push(...roles(v, s));
    if (s !== v.souffrant && !v.contracts.some((c) => c.owner === s)) parts.push('aucun contrat');
    id.append(top, el('span', 'cv-muted cv-small', parts.join(' · ')));
    box.append(id, contratsDe(v, s));
    const l = s === 'fantome' ? undefined : v.lanterns[s];
    if (l && l !== 'disponible') box.append(lanterneDe(l));
    if (s === 'fantome' && v.fantome) {
      const piles = el('div', 'cv-piles');
      piles.dataset.fantome = '';
      piles.setAttribute('role', 'group');
      piles.setAttribute('aria-label', 'Piles du voyageur fantôme');
      v.fantome.piles.forEach(({ top: c, hidden }, i) => {
        const pile = el('div', 'cv-pile');
        pile.dataset.pile = '';
        if (hidden) pile.append(at(carte(null, 48), 'position:absolute;left:4px;top:5px'));
        const ok = !!fant && fant.can(c);
        const on = !!jeu && jeu.fantome && sameCard(jeu.card, c);
        const b = btn('', `cv-carte-b${on ? ' is-sel' : ''}${fant && !ok ? ' is-off' : ''}`, () => { if (ok) { jeu = { card: c, fantome: true }; rerender(); } });
        b.disabled = !ok;
        b.dataset.focus = `f${i}`;
        b.setAttribute('aria-pressed', String(on));
        b.setAttribute('aria-label', `${cardName(c)}${fant && !ok ? ', non jouable' : ''}`);
        b.append(carte(c, 48, { lueur: ok }));
        pile.append(b);
        piles.append(pile);
      });
      box.append(piles);
    }
    return box;
  }

  function dernierPli(v: View, me: string, t: Trick): HTMLElement {
    const voile = el('div', 'cv-voile');
    const d = el('section', 'cv-dernier');
    d.dataset.dernier = '';
    d.setAttribute('aria-label', 'Dernier pli');
    d.append(el('h2', 'cv-h3', `Dernier pli · ${t.winner ? `${nom(t.winner)} l’a remporté` : ''}`));
    const row = el('div', 'cv-row cv-center-row cv-dernier-cartes');
    for (const p of t.plays) {
      const c = el('div', `cv-pli-c${p.seat === t.winner ? ' is-mene' : ''}`);
      c.append(carte(p.card, 84), pill(v, p.seat, me, 'cv-pill cv-pill--s'));
      row.append(c);
    }
    d.append(row, focusKey(btn('Fermer', 'cv-btn-ghost', () => { revoir = false; rerender(); }), 'fermer'));
    voile.append(d);
    return voile;
  }

  function panneauLanterne(v: View): HTMLElement {
    const voileVent = has(mission(v), 'ventDeSable');
    const voile = el('div', 'cv-voile');
    const p = el('section', 'cv-lanterne');
    p.setAttribute('aria-labelledby', 'cv-lt-titre');
    const gauche = el('div', 'cv-lanterne-g');
    const big = lanterneSvg(voileVent ? null : (lant.pos ?? 'milieu'));
    big.setAttribute('width', '160');
    big.setAttribute('height', '256');
    gauche.append(big, el('div', 'cv-muted cv-center', 'Une seule fois par étape. La carte reste dans ta main, exposée à tous ; tu la joueras plus tard.'));
    const droite = el('div', 'cv-lanterne-d');
    const h = el('h2', 'cv-h2', 'Lever la lanterne');
    h.id = 'cv-lt-titre';
    droite.append(h, el('p', 'cv-muted cv-p', voileVent ? 'Choisis la carte à montrer. Les étoiles ne se montrent jamais.' : 'Choisis une carte, puis ce que la flamme dit d’elle. Les étoiles ne se montrent jamais.'));
    const cards = el('div', 'cv-lanterne-main');
    const n = v.hand.length;
    const step = n > 1 ? Math.min(112, (620 - 104) / (n - 1)) : 0;
    v.hand.forEach((c, i) => {
      const star = c.s === 'etoile';
      const on = !!lant.card && sameCard(lant.card, c);
      const b = btn('', 'cv-carte-b', () => {
        if (star) return;
        const ok = lanternOptions(v.hand, c);
        lant = { open: true, card: c, pos: ok.length === 1 ? ok[0]! : null };
        rerender();
      });
      b.style.cssText = `left:${(i * step).toFixed(0)}px;top:${on ? 0 : 20}px;${star ? 'opacity:.4' : ''}`;
      b.disabled = star;
      b.dataset.lant = '';
      b.dataset.focus = `l${i}`;
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-label', `${cardName(c)}${star ? ', une étoile ne se montre jamais' : ''}`);
      b.append(carte(c, 104, { lueur: on }));
      cards.append(b);
    });
    droite.append(cards);
    const ok = lant.card ? lanternOptions(v.hand, lant.card) : [];
    if (voileVent) {
      const vb = el('div', 'cv-vent');
      vb.append(el('div', 'cv-vent-t', 'Vent de sable : la lanterne est voilée'), el('div', 'cv-muted', 'Pour cette étape, tu montres la carte sans dire si c’est ta plus forte, ta seule ou ta plus faible.'));
      droite.append(vb);
    } else {
      const g = el('div', 'cv-options');
      g.setAttribute('role', 'radiogroup');
      g.setAttribute('aria-label', 'Ce que dit la lanterne');
      for (const [id, position, titre] of [['haut', 'En haut', 'Ma plus forte'], ['milieu', 'Au milieu', 'Ma seule'], ['bas', 'En bas', 'Ma plus faible']] as const) {
        const permis = ok.includes(id);
        const b = btn('', `cv-option${lant.pos === id ? ' is-on' : ''}`, () => { if (permis) { lant = { ...lant, pos: id }; rerender(); } });
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(lant.pos === id));
        b.disabled = !permis;
        b.dataset.focus = `o${id}`;
        b.append(el('div', 'cv-option-p', position), el('div', 'cv-option-t', titre), el('div', 'cv-muted cv-small', !lant.card ? 'Choisis d’abord une carte' : permis ? 'Vrai pour cette carte' : 'Faux pour cette carte'));
        g.append(b);
      }
      droite.append(g);
    }
    const pret = !!lant.card && (voileVent || lant.pos !== null);
    const dit = lant.pos === 'haut' ? 'sa plus forte' : lant.pos === 'bas' ? 'sa plus faible' : lant.pos === 'milieu' ? 'sa seule' : '';
    const pied = el('div', 'cv-lanterne-pied');
    const resume = el('span', 'cv-muted cv-push-r', !lant.card ? 'Aucune carte choisie' : voileVent ? `Tout le monde verra ${cardName(lant.card)}, sans indication.`
      : dit ? `Tout le monde verra : ${cardName(lant.card)}, ${dit}.` : `${cardName(lant.card)} : choisis ce que dit la flamme.`);
    resume.setAttribute('aria-live', 'polite');
    const lever = focusKey(btn('Lever la lanterne', 'cv-btn-or', () => {
      if (!pret || !lant.card) return;
      client.act('lanterne', { card: lant.card, pos: voileVent ? null : lant.pos });
      lant = { open: false, card: null, pos: null };
      rerender();
    }), 'lever');
    lever.dataset.lever = '';
    lever.disabled = !pret;
    pied.append(resume, focusKey(btn('Annuler', 'cv-btn-ghost', () => { lant = { open: false, card: null, pos: null }; rerender(); }), 'annuler'), lever);
    droite.append(pied);
    p.append(gauche, droite);
    voile.append(p);
    return voile;
  }

  function renderPlis(v: View, me: string): HTMLElement {
    const page = screen('cv-table cv-plis');
    page.append(svg('0 0 1366 768', '<g fill="#F4C969" opacity=".55"><circle cx="120" cy="90" r="1.2"/><circle cx="260" cy="160" r=".9"/><circle cx="880" cy="120" r="1.3"/><circle cx="990" cy="200" r=".8"/><circle cx="60" cy="470" r="1"/><circle cx="1020" cy="420" r="1.1"/><circle cx="340" cy="520" r=".8"/></g><path d="M0 560 C160 520 300 548 460 528 C640 506 800 540 1064 516 V768 H0 Z" fill="#1E1739" opacity=".7"/>', { width: '1366', height: '768', class: 'cv-abs' }));
    const tr = v.trick;
    const plays = tr?.plays ?? [];
    const led = plays[0]?.card.s ?? null;
    const toPlay = toPlayOf(v);
    const pending = !!v.distress && !v.distress.done;
    const sl = slots(v, me);
    const myTurn = toPlay === me && !pending;
    const ghostTurn = toPlay === 'fantome' && me === v.chef && !pending;
    const okHand = myTurn ? playable(v.hand, led) : [];
    const okGhost = ghostTurn && v.fantome ? playable(v.fantome.piles.map((x) => x.top), led) : [];
    const holds = (cs: Card[], c: Card): boolean => cs.some((x) => sameCard(x, c));

    page.append(head(v, `Pli ${v.trickNo} sur ${v.totalTricks}`, tr && plays[0] ? `Entame : ${nom(tr.leader)} · ${suitName(plays[0].card.s)} demandé` : ''));
    page.append(el('div', 'cv-tapis cv-tapis--pli'), svg('0 0 420 290', '<path d="M210 120 L240 145 L210 170 L180 145Z" fill="none" stroke="#C9953E" stroke-opacity=".45" stroke-width="2"/><path d="M210 100 L262 145 L210 190 L158 145Z" fill="none" stroke="#C9953E" stroke-opacity=".25" stroke-width="2"/>', { width: '420', height: '290', class: 'cv-tapis-motif' }));

    // Cartes jouées devant chaque siège ; la gagnante provisoire « mène le pli ».
    const best = plays.length ? trickWinner(plays) : -1;
    plays.forEach((p, i) => {
      const [x, y, r] = POSE[sl.get(p.seat) ?? 't'];
      const c = at(el('div', `cv-joue${i === best ? ' is-mene' : ''}`), `left:${x}px;top:${y}px;transform:rotate(${r}deg)`);
      c.append(carte(p.card, 84));
      c.setAttribute('aria-label', `${nom(p.seat)} : ${cardName(p.card)}`);
      page.append(c);
      if (i === best) page.append(at(el('div', 'cv-mene', 'mène le pli'), `left:${x + 92}px;top:${y + 14}px`));
    });
    if (myTurn) page.append(at(el('div', 'cv-a-toi', 'À toi'), `left:${POSE.b[0]}px;top:${POSE.b[1]}px`));
    // Après un pli : qui l'a remporté et ce qu'il a livré (le dernier pli reste consultable).
    const lt = v.lastTrick;
    if (lt?.winner && !plays.length && !pending) {
      const del = v.contracts.filter((c) => c.doneAt === v.trickNo - 2).map((c) => cardName(c.card));
      const b = el('div', `cv-bandeau${del.length ? ' is-livre' : ''}`, `${nom(lt.winner)} remporte le pli${del.length ? ` et livre ${del.join(', ')}` : ''}.`);
      page.append(b);
    }

    // Les autres voyageurs.
    for (const [s, slot] of sl) {
      if (s === me) continue;
      page.append(siege(v, s, slot, me, s === 'fantome' && ghostTurn ? { can: (c) => holds(okGhost, c) } : null));
    }

    // Moi : identité, contrats, lanterne.
    const moi = el('div', 'cv-moi-pli');
    const id = el('div', 'cv-row');
    id.append(pill(v, me, me, 'cv-pill cv-pill--l'));
    if (me === v.chef) id.append(chefBadge('chef'));
    moi.append(id);
    if (roles(v, me).length) moi.append(el('span', 'cv-muted cv-small', roles(v, me).join(' · ')));
    // Contrats et lanterne côte à côte : empilés, ils débordaient sous la scène.
    const mes = el('div', 'cv-row cv-moi-objets');
    mes.append(contratsDe(v, me));
    moi.append(mes);
    const ml = v.lanterns[me];
    if (ml && ml !== 'disponible') mes.append(lanterneDe(ml));
    else if (v.canLantern) moi.append(focusKey(btn('Lever la lanterne', 'cv-btn-ghost', () => { lant = { open: true, card: null, pos: null }; rerender(); }), 'lanterne'));
    else if (ml === 'disponible') {
      const silence = mission(v).rules.find((r) => r.k === 'silenceAvant') as { n: number } | undefined;
      const tot = silence && !lanternAllowed(mission(v), v.trickNo - 1);
      moi.append(el('span', 'cv-muted cv-small', tot ? `Lanterne : pas avant le pli ${silence.n}` : 'Lanterne : avant la première carte d’un pli'));
    }
    page.append(moi);

    // Ma main : seules les cartes jouables sont actives.
    if (jeu && !(jeu.fantome ? holds(okGhost, jeu.card) : holds(okHand, jeu.card))) jeu = null;
    const main = el('div', 'cv-main-pli');
    main.dataset.main = '';
    main.setAttribute('role', 'group');
    main.setAttribute('aria-label', 'Ta main');
    const n = v.hand.length;
    const step = n > 1 ? Math.min(78, (600 - 104) / (n - 1)) : 0;
    const x0 = (600 - (104 + step * (n - 1))) / 2;
    v.hand.forEach((c, k) => {
      const ok = holds(okHand, c);
      const on = !!jeu && !jeu.fantome && sameCard(jeu.card, c);
      const b = btn('', `cv-carte-b${myTurn && !ok ? ' is-off' : ''}`, () => { if (ok) { jeu = { card: c, fantome: false }; rerender(); } });
      b.style.cssText = `left:${(x0 + k * step).toFixed(0)}px;top:${on ? 0 : 22}px;transform:rotate(${((k - (n - 1) / 2) * 2.2).toFixed(1)}deg)`;
      b.disabled = !ok;
      b.dataset.focus = `h${k}`;
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-label', `${cardName(c)}${myTurn && !ok ? ', non jouable' : ''}`);
      b.append(carte(c, 104, { lueur: myTurn && ok }));
      main.append(b);
    });
    page.append(main);

    // Jouer et ce qu'on attend (tiré de la vue, jamais de `active` seul).
    const act = el('div', 'cv-jouer');
    const jouer = focusKey(btn(jeu ? `Jouer ${cardName(jeu.card)}` : 'Jouer', 'cv-btn-or', () => {
      if (!jeu) return;
      client.act('jouer', jeu.fantome ? { card: jeu.card, pourFantome: true } : { card: jeu.card });
    }), 'jouer');
    jouer.dataset.jouer = '';
    jouer.disabled = !jeu;
    const wait = el('span', 'cv-muted cv-small');
    wait.dataset.attente = '';
    wait.setAttribute('role', 'status');
    const follow = led ? v.hand.filter((c) => c.s === led).length : 0;
    wait.textContent = pending ? 'Feu de détresse en cours : on joue une fois les cartes échangées.'
      : myTurn ? (!led ? 'À toi d’entamer : n’importe quelle carte.' : follow ? `Tu dois fournir ${suitName(led)} : ${plural(follow, 'carte')} jouable${follow > 1 ? 's' : ''}.` : `Tu n’as pas de ${suitName(led)} : joue n’importe quelle carte.`)
        : ghostTurn ? 'Joue pour le voyageur fantôme : choisis une de ses cartes visibles.'
          : toPlay === 'fantome' ? `${nom(v.chef!)} joue pour le voyageur fantôme.`
            : toPlay ? `${nom(toPlay)} ${plays.length ? 'doit jouer' : 'entame'}.` : '';
    act.append(jouer, wait);
    page.append(act);

    // Colonne de droite : étape, feu, ordre des livraisons, journal, dernier pli.
    const aside = el('aside', 'cv-aside');
    aside.append(etapeSec(v));
    if (v.canDistress || (v.distress && (!v.distress.done || (v.trickNo === 1 && !plays.length)))) aside.append(feuPanel(v, me));
    aside.append(ordreSec(v, me), journal(v));
    const rv = focusKey(btn('Revoir le dernier pli', 'cv-btn-ghost', () => { revoir = true; rerender(); }), 'revoir');
    rv.disabled = !lt;
    aside.append(rv);
    page.append(aside);
    if (revoir && lt) page.append(dernierPli(v, me, lt));
    if (lant.open && v.canLantern) page.append(panneauLanterne(v));
    return page;
  }
  function ordreSec(v: View, me: string): HTMLElement {
    const sealed = v.contracts.some((c) => c.token);
    const s = section(sealed ? 'Ordre des livraisons' : 'Contrats');
    for (const c of [...v.contracts].sort((a, b) => sealRank(a) - sealRank(b))) {
      const r = el('div', 'cv-livr');
      r.append(c.token ? sceau(c.token, 26) : el('span', 'cv-livr-vide'), el('span', 'cv-grow', `${cardName(c.card)} · ${c.owner ? `${nom(c.owner)}${c.owner === me ? ' (toi)' : ''}` : '—'}`));
      r.append(c.doneAt !== null ? el('span', 'cv-ok', `✓ pli ${c.doneAt + 1}`) : el('span', 'cv-muted', 'à venir'));
      s.append(r);
    }
    return s;
  }
  function journal(v: View): HTMLElement {
    const log = section('Journal', 'cv-journal');
    log.dataset.journal = '';
    log.setAttribute('aria-live', 'polite');
    for (const l of v.log.slice(-9)) log.append(el('div', 'cv-sec-s', say(l)));
    return log;
  }

  // --- fins d'étape --------------------------------------------------------------------------------
  function renderFin(v: View, me: string): HTMLElement {
    const n = v.mission ?? 1;
    const o = v.outcome;
    const essais = v.attempts[String(n)] ?? 1;
    const retour = focusKey(btn('Retour à la route', 'cv-btn-ghost cv-btn-l', () => { routeSel = null; relance = null; client.act('continuer', {}); }), 'route');
    if (o?.status === 'win') {
      const page = screen('cv-fin cv-reussite');
      page.append(svg('0 0 1366 768', `<g fill="#F4C969" opacity=".7"><circle cx="140" cy="90" r="1.4"/><circle cx="320" cy="60" r="1"/><circle cx="1040" cy="80" r="1.6"/><circle cx="1220" cy="150" r="1"/><circle cx="900" cy="40" r="1.1"/><circle cx="520" cy="120" r=".9"/></g>
<path d="M0 600 C220 560 420 610 683 580 C940 552 1140 600 1366 570 V768 H0Z" fill="#2A1A2E"/><ellipse cx="683" cy="610" rx="150" ry="26" fill="#2E6B4E" opacity=".9"/>
<path d="M630 600 C626 560 640 530 652 512 M660 600 C664 556 680 528 700 516 M720 602 C718 570 730 548 742 538" stroke="#3C5620" stroke-width="5" fill="none" stroke-linecap="round"/>
<g fill="#55752C"><path d="M652 512 l-26 6 22 -14z"/><path d="M652 512 l14 -22 -2 26z"/><path d="M700 516 l26 -4 -22 14z"/><path d="M700 516 l-8 -24 14 20z"/><path d="M742 538 l22 2 -20 8z"/></g>`, { width: '1366', height: '768', class: 'cv-abs' }));
      const hero = el('div', 'cv-hero');
      hero.setAttribute('role', 'status');
      const sealed = v.contracts.some((c) => c.token);
      const next = n < 50 && regionOf(n + 1) !== regionOf(n) ? ` La caravane entre dans ${regionOf(n + 1)}.` : '';
      hero.append(el('div', 'cv-hero-k is-vert', `Étape ${n} franchie · ${plural(essais, 'tentative')}`), el('h1', 'cv-hero-t', 'Contrats honorés'),
        el('p', 'cv-hero-p', `Tous les contrats ont été livrés${sealed ? ', dans l’ordre des sceaux' : ''}.${next}`));
      const row = el('div', 'cv-fin-contrats');
      for (const c of [...v.contracts].sort((a, b) => (a.doneAt ?? 99) - (b.doneAt ?? 99))) {
        const col = el('div', 'cv-contrat-col');
        const who = c.owner ? pill(v, c.owner, me, 'cv-pill cv-pill--s') : el('span', 'cv-pill cv-pill--s');
        who.textContent += c.doneAt !== null ? ` · pli ${c.doneAt + 1}` : '';
        col.append(contrat(c, nom), who);
        row.append(col);
      }
      const btns = el('div', 'cv-fin-btns');
      if (n < 50) btns.append(focusKey(btn(`Étape ${n + 1}`, 'cv-btn-or cv-btn-l', () => { routeSel = n + 1; relance = n + 1; client.act('continuer', {}); }), 'suivante'));
      btns.append(retour);
      page.append(hero, row, btns);
      return page;
    }
    const page = screen('cv-fin cv-echec');
    page.append(svg('0 0 1366 768', '<path d="M0 260 C240 230 420 290 680 250 C920 214 1120 270 1366 240" fill="none" stroke="#C98A4A" stroke-opacity=".12" stroke-width="90"/><path d="M0 420 C260 380 480 450 720 410 C960 372 1160 430 1366 400" fill="none" stroke="#C98A4A" stroke-opacity=".1" stroke-width="120"/><path d="M0 640 C260 600 460 650 683 620 C900 592 1120 640 1366 610 V768 H0Z" fill="#241A2C"/>', { width: '1366', height: '768', class: 'cv-abs' }));
    const reason = o?.status === 'fail' ? o.reason : '';
    const hero = el('div', 'cv-hero cv-hero--echec');
    hero.append(el('div', 'cv-hero-k is-braise', `Étape ${n} · tentative ${essais}`), el('h1', 'cv-hero-t', 'La caravane s’égare'), el('p', 'cv-hero-p', 'Personne n’a démérité seul : on repart ensemble.'));
    // Le contrat en cause, désigné par les règles.
    const culprit = o?.status === 'fail' && o.contract !== undefined ? v.contracts[o.contract] : undefined;
    const box = el('section', 'cv-echec-box');
    box.setAttribute('role', 'alert');
    const art = el('div', 'cv-row cv-echec-art');
    if (culprit) {
      art.append(at(carte(culprit.card, 84), 'transform:rotate(-4deg)'), contrat(culprit, nom, { rompu: true }));
    } else {
      for (const c of v.contracts) art.append(mini(c, v.contracts.length > 4 ? 0.55 : 0.75));
    }
    const txt = el('div', 'cv-echec-txt');
    txt.append(el('div', 'cv-hero-k is-braise cv-small2', `Pli ${v.trickNo} · ce qui a mal tourné`), el('div', 'cv-echec-t', say(reason)));
    if (reason.includes('promis à')) txt.append(el('div', 'cv-muted cv-p', 'Un contrat ne compte que si son propriétaire remporte le pli qui contient la carte.'));
    box.append(art, txt);
    const stats = el('div', 'cv-fin-stats');
    const stat = (label: string, value: string): HTMLElement => {
      const d = el('div', 'cv-stat');
      d.append(el('div', 'cv-muted cv-small', label), el('div', 'cv-stat-n', value));
      return d;
    };
    stats.append(stat('Contrats livrés', `${v.contracts.filter((c) => c.doneAt !== null).length} sur ${v.contracts.length}`), stat('Plis joués', `${v.trickNo} sur ${v.totalTricks}`), stat('Prochaine tentative', String(essais + 1)));
    const btns = el('div', 'cv-fin-btns');
    btns.append(focusKey(btn('Retenter l’étape', 'cv-btn-or cv-btn-l', () => { routeSel = n; relance = n; client.act('continuer', {}); }), 'retenter'));
    if (v.lastTrick) btns.append(focusKey(btn('Revoir le dernier pli', 'cv-btn-ghost cv-btn-l', () => { revoir = true; rerender(); }), 'revoir'));
    btns.append(retour);
    page.append(hero, box, stats, btns);
    if (revoir && v.lastTrick) page.append(dernierPli(v, me, v.lastTrick));
    return page;
  }
  function renderTerminee(v: View): HTMLElement {
    const page = screen('cv-fin');
    const box = el('div', 'cv-fin-box');
    box.setAttribute('role', 'status');
    box.append(el('h1', 'cv-h1', v.won.length === 50 ? 'La route est achevée !' : 'Fin du voyage'), el('p', '', `Campagne terminée : ${plural(v.won.length, 'étape')} franchie${v.won.length > 1 ? 's' : ''} sur 50.`));
    page.append(box);
    return page;
  }

  function render(pv: PV): void {
    const v = pv.view;
    const me = pv.me;
    if (v.phase !== 'route') confirmEnd = false;
    if (v.phase !== 'route' && v.phase !== 'fin') routeSel = null; // la fin d'étape choisit l'étape à présélectionner sur la route
    const key = `${v.mission}:${v.phase}:${v.trickNo}:${v.trick?.plays.length ?? -1}`;
    if (key !== pliKey) { pliKey = key; jeu = null; revoir = false; }
    if (!v.canLantern) lant = { open: false, card: null, pos: null };
    if (!v.distress || v.distress.done) cede = null;
    const active = document.activeElement as HTMLElement | null;
    const fk = active && stage.contains(active) ? active.dataset?.focus : undefined;
    const page = pv.result !== undefined ? renderTerminee(v)
      : v.phase === 'route' || v.mission === null ? renderRoute(v, me)
        : v.phase === 'designation' ? renderDesignation(v, me)
          : v.phase === 'repartition' ? renderRepartition(v, me)
            : v.phase === 'plis' ? renderPlis(v, me)
              : renderFin(v, me);
    const a = alertBox();
    if (a) page.append(a);
    root.dataset.screen = v.phase;
    stage.replaceChildren(page);
    if (fk) stage.querySelector<HTMLElement>(`[data-focus="${fk}"]`)?.focus(); // le focus survit au rendu
    if (v.phase !== 'fin') {
      const go = relance;
      relance = null;
      if (go !== null && v.phase === 'route' && pv.result === undefined && v.unlocked.includes(go)) client.act('partir', { mission: go });
    }
  }

  client.onView((pv) => { last = pv; render(pv); });
  client.onError((e) => showError(e.message));
}

const app = typeof document === 'undefined' ? null : document.getElementById('app');
if (app) mount(app, connect<View>());
