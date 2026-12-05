// Interface « Caravane » : transcription du canevas de direction artistique (écrans 1366×768, mis à l'échelle de la fenêtre).
// Hors du lot typé (DOM) ; couvert par main.test.ts.
import '@webgames/sdk/theme.css';
import './style.css';
import { connect, type GameClient } from '@webgames/sdk/client';
import type { View } from '../src/rules.ts';
import { cardName, passTargets, sameCard, suitName, type Card, type Seat } from '../src/core.ts';
import { MISSIONS, REGIONS, regionOf, ruleLabel, type Mission, type Rule } from '../src/missions.ts';
import { SEATS, carte, chefSvg, contrat, el, feuSvg, sceau, svg } from './art.ts';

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
  let error = '';
  let errTimer: ReturnType<typeof setTimeout> | undefined;
  const rerender = (): void => { if (last) render(last); };

  /** Chaîne des règles (« @{id} », « Fantôme ») → texte avec les pseudos ; toujours affichée par textContent. */
  const say = (s: string): string => s.replace(/@\{([^}]*)\}/g, (_, id: string) => client.nameOf(id)).replace(/\bFantôme\b/g, 'Voyageur fantôme');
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
    for (const r of m.rules) s.append(el('div', 'cv-sec-s', ruleLabel(r)));
    return s;
  }
  function alertBox(): HTMLElement | null {
    if (!error) return null;
    const a = el('div', 'cv-toast', error);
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
    const lines = m.rules.map(ruleLabel);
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
    top.append(el('div', 'cv-titre', me === chef ? `Désigne ${what}` : 'Le chef désigne…'), el('div', 'cv-muted cv-sous', ruleLabel(rule)));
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

  // --- pli (provisoire : l'écran complet viendra ensuite) --------------------------------------
  function renderPlis(v: View, me: string): HTMLElement {
    const page = screen('cv-table');
    const tr = v.trick;
    const seats = v.seats;
    const toPlay = tr ? seats[(seats.indexOf(tr.leader) + tr.plays.length) % seats.length]! : null;
    const pending = !!v.distress && !v.distress.done;
    const led = tr?.plays[0]?.card;
    const status = el('div', 'cv-titre');
    status.setAttribute('aria-live', 'polite');
    status.textContent = pending ? 'Feu de détresse en cours' : !toPlay ? '' : toPlay === me ? (tr!.plays.length ? 'À toi de jouer' : 'À toi d’entamer')
      : toPlay === 'fantome' ? (me === v.chef ? 'Joue pour le voyageur fantôme' : 'Le chef joue pour le voyageur fantôme') : `${nom(toPlay)} ${tr!.plays.length ? 'doit jouer' : 'entame'}`;
    const top = el('div', 'cv-titres');
    top.append(status);
    const plays = el('div', 'cv-pli');
    for (const p of tr?.plays ?? []) {
      const c = el('div', 'cv-pli-c');
      c.append(carte(p.card, 84), pill(v, p.seat, me, 'cv-pill cv-pill--s'));
      plays.append(c);
    }
    const aside = el('aside', 'cv-aside');
    if (v.canDistress || (v.distress && (!v.distress.done || (v.trickNo === 1 && !tr?.plays.length)))) aside.append(feuPanel(v, me));
    const log = section('Journal', 'cv-journal');
    for (const l of v.log.slice(-8)) log.append(el('div', 'cv-sec-s', say(l)));
    aside.append(log);
    const moi = el('div', 'cv-moi');
    moi.append(pill(v, me, me, 'cv-pill cv-pill--l'));
    if (me === v.chef) moi.append(chefBadge('chef'));
    page.append(head(v, `Pli ${v.trickNo} sur ${v.totalTricks}`, tr && led ? `Entame : ${nom(tr.leader)} · ${suitName(led.s)} demandé` : ''), top, el('div', 'cv-tapis cv-tapis--pli'), plays, moi, handFan(v, 100, 66), aside);
    return page;
  }

  // --- fin d'étape et de campagne (provisoires) --------------------------------------------------
  function renderFin(v: View): HTMLElement {
    const page = screen('cv-fin');
    const o = v.outcome;
    const box = el('div', 'cv-fin-box');
    box.setAttribute('role', 'status');
    box.append(el('h1', 'cv-h1', o?.status === 'win' ? 'Étape réussie' : 'La caravane s’est perdue'));
    if (o?.status === 'fail') box.append(el('p', '', say(o.reason)));
    box.append(focusKey(btn('Continuer', 'cv-btn-or cv-btn-l', () => client.act('continuer', {})), 'continuer'));
    page.append(head(v, 'Fin de l’étape'), box);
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
    if (v.phase !== 'route') { confirmEnd = false; routeSel = null; }
    if (!v.distress || v.distress.done) cede = null;
    const active = document.activeElement as HTMLElement | null;
    const fk = active && stage.contains(active) ? active.dataset?.focus : undefined;
    const page = pv.result !== undefined ? renderTerminee(v)
      : v.phase === 'route' || v.mission === null ? renderRoute(v, me)
        : v.phase === 'designation' ? renderDesignation(v, me)
          : v.phase === 'repartition' ? renderRepartition(v, me)
            : v.phase === 'plis' ? renderPlis(v, me)
              : renderFin(v);
    const a = alertBox();
    if (a) page.append(a);
    root.dataset.screen = v.phase;
    stage.replaceChildren(page);
    if (fk) stage.querySelector<HTMLElement>(`[data-focus="${fk}"]`)?.focus(); // le focus survit au rendu
  }

  client.onView((pv) => { last = pv; render(pv); });
  client.onError((e) => showError(e.message));
}

const app = typeof document === 'undefined' ? null : document.getElementById('app');
if (app) mount(app, connect<View>());
