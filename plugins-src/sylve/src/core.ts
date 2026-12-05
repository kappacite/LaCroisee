import type { PlayerId, Random } from '@webgames/sdk';
import { FOYERS, GARDIENS, RECRUES, type Aura, type Cond, type Effect, type Foyer, type Gardien, type Recrue, type What } from './cards.ts';

export interface Owned { uid: number; card: string }
/** recrues dans l'ordre d'acquisition. */
export interface Player { eclats: number; foyers: Owned[]; recrues: Owned[]; gardiens: Owned[]; main: string[] }
/** deck[0] = dessus de la pioche. */
export interface Table { seats: PlayerId[]; p: Record<string, Player>; deck: string[]; discard: string[]; gDeck: string[]; clairiere: string[]; nextUid: number }
/** eclats : Éclats du propriétaire quand la carte a commencé à se résoudre (posé par resolve à l'effet 0). */
export interface Wake { owner: PlayerId; uid: number; card: string; eclats?: number }
/**
 * Choix attendu du propriétaire de la carte. Réponses : joueur → PlayerId | 'stock' ; recrues → uid[] (1 à n) ;
 * oui → boolean ; clairiere → index ; propre → uid d'une de ses recrues ; gardien → uid d'un Gardien éveillé.
 */
export type Need =
  | { k: 'joueur'; options: (PlayerId | 'stock')[] } | { k: 'recrues'; of: PlayerId[]; n: number } | { k: 'oui' }
  | { k: 'clairiere' } | { k: 'propre'; what: What } | { k: 'gardien'; of: PlayerId[] };

const REC: Record<string, Recrue> = Object.fromEntries(RECRUES.map((c) => [c.id, c]));
const GAR: Record<string, Gardien> = Object.fromEntries(GARDIENS.map((c) => [c.id, c]));
const FOY: Record<string, Foyer> = Object.fromEntries(FOYERS.map((c) => [c.id, c]));
const card = (id: string) => (REC[id] ?? GAR[id] ?? FOY[id])!;
export const cardName = (id: string): string => card(id).name;
export const effectsOf = (id: string): Effect[] => card(id).effects;

const who = (p: PlayerId) => `@{${p}}`;
const ecl = (n: number) => `${n} Éclat${n > 1 ? 's' : ''}`;
const order = (t: Table, p: PlayerId) => { const i = t.seats.indexOf(p); return [...t.seats.slice(i), ...t.seats.slice(0, i)]; };
const others = (t: Table, p: PlayerId) => order(t, p).slice(1);
export const hasAura = (t: Table, p: PlayerId, a: Aura): boolean => t.p[p]!.gardiens.some((g) => GAR[g.card]!.aura === a);
export const matches = (id: string, what: What) => {
  const r = REC[id]!;
  return what === 'recrue' || (what === 'humain' ? r.type !== 'bete' : r.type === what || r.aff === what);
};
const count = (pl: Player, what: What) => pl.recrues.filter((c) => matches(c.card, what)).length;
const test = (pl: Player, c: Cond, eclats: number) =>
  c.k === 'possede' ? count(pl, c.what) >= c.n : c.k === 'eclatsMax' ? eclats <= c.n : count(pl, c.what) === 0;
/** Prend n Éclats (pas plus que la victime n'en a ; stock illimité). */
const take = (t: Table, from: PlayerId | 'stock', to: PlayerId, n: number) => {
  const k = from === 'stock' ? n : Math.min(n, t.p[from]!.eclats);
  if (from !== 'stock') t.p[from]!.eclats -= k;
  t.p[to]!.eclats += k;
  return k;
};
const remove = (list: Owned[], uid: number): Owned => {
  const j = list.findIndex((c) => c.uid === uid);
  if (j < 0) throw new Error(`Carte ${uid} introuvable.`);
  return list.splice(j, 1)[0]!;
};
const reform = (t: Table, random: Random) => {
  if (t.deck.length === 0 && t.discard.length > 0) { t.deck = random.shuffle(t.discard); t.discard = []; }
};

/** Ordre : actif puis horaire ; pour chacun Foyers, Gardiens actifs (seulement chez l'actif), recrues. */
export function wakeQueue(t: Table, active: PlayerId, total: number, onlyActive: boolean): Wake[] {
  const q: Wake[] = [];
  for (const p of onlyActive ? [active] : order(t, active)) {
    const pl = t.p[p]!;
    const add = (c: Owned) => q.push({ owner: p, uid: c.uid, card: c.card });
    pl.foyers.filter((c) => FOY[c.card]!.ns.includes(total)).forEach(add);
    if (p === active) pl.gardiens.filter((c) => GAR[c.card]!.n === total).forEach(add);
    pl.recrues.filter((c) => REC[c.card]!.n === total).forEach(add);
  }
  return q;
}

export const stillOwned = (t: Table, w: Wake): boolean => {
  const pl = t.p[w.owner]!;
  return [...pl.foyers, ...pl.gardiens, ...pl.recrues].some((c) => c.uid === w.uid);
};

class Pending { constructor(readonly need: Need) {} }

/**
 * Résout l'effet i d'une carte éveillée. `choices` = réponses aux besoins déjà retournés pour cet effet, dans l'ordre.
 * Si un choix manque, retourne { need } sans rien changer ; un choix invalide lève une Error (message français).
 */
export function resolve(t: Table, w: Wake, i: number, choices: unknown[], random: Random): { need: Need } | { log: string[] } {
  const e = effectsOf(w.card)[i];
  if (!e) throw new Error(`${cardName(w.card)} n’a pas d’effet ${i}.`);
  const me = w.owner, pl = t.p[me]!;
  if (i === 0) w.eclats = pl.eclats; // les conditions des effets suivants voient les Éclats d'avant la carte
  const start = w.eclats ?? pl.eclats;
  const head = `${who(me)} — ${cardName(w.card)} :`;
  const log: string[] = [];
  const say = (s: string) => log.push(`${head} ${s}`);
  const loup = hasAura(t, me, 'loupAlpha') ? 1 : 0;
  let k = 0;
  const next = (need: Need): unknown => { if (k >= choices.length) throw new Pending(need); return choices[k++]; };
  /** 0 option → null, 1 → elle-même, sinon on demande. */
  const pick = <T>(need: Need, options: T[]): T | null => {
    if (options.length <= 1) return options[0] ?? null;
    const c = next(need);
    if (!options.includes(c as T)) throw new Error('Ce choix n’est pas possible.');
    return c as T;
  };
  const yes = () => { const c = next({ k: 'oui' }); if (typeof c !== 'boolean') throw new Error('Réponds par oui ou par non.'); return c; };
  /** De 1 à n recrues parmi celles des joueurs `of` ; toutes si pas plus de n. */
  const pickRecrues = (of: PlayerId[], n: number): number[] => {
    const opts = of.flatMap((p) => t.p[p]!.recrues.map((c) => c.uid));
    if (opts.length <= n) return opts;
    const c = next({ k: 'recrues', of, n });
    if (!Array.isArray(c) || c.length < 1 || c.length > n || new Set(c).size !== c.length || !c.every((u) => opts.includes(u as number)))
      throw new Error(`Choisis de 1 à ${n} recrue${n > 1 ? 's' : ''} parmi celles proposées.`);
    return c as number[];
  };
  const ownerOf = (uid: number, field: 'recrues' | 'gardiens') => t.seats.find((p) => t.p[p]![field].some((c) => c.uid === uid))!;
  const discard = (uid: number) => {
    const p = ownerOf(uid, 'recrues');
    const c = remove(t.p[p]!.recrues, uid);
    t.discard.push(c.card);
    return `${who(p)} défausse ${cardName(c.card)}`;
  };
  const sources = () => [...others(t, me).filter((p) => t.p[p]!.eclats > 0 && !hasAura(t, p, 'sourceClaire')), 'stock' as const];
  const steal = (from: PlayerId | 'stock', n: number) =>
    say(`vole ${ecl(take(t, from, me, n))} ${from === 'stock' ? 'au stock' : `à ${who(from)}`}.`);
  const open = (p: PlayerId) => !hasAura(t, p, 'sourceClaire');

  try {
    switch (e.k) {
      case 'gain': {
        if (e.si && !test(pl, e.si, start)) { say('condition non remplie.'); break; }
        let n = e.n;
        if (i === 0 && FOY[w.card]) {
          n += hasAura(t, me, 'abeilles') ? 1 : 0;
          n = Math.max(0, n - others(t, me).filter((p) => hasAura(t, p, 'gel')).length);
        }
        pl.eclats += n;
        say(`+${ecl(n)}.`);
        break;
      }
      case 'parCarte': {
        const n = Math.min(count(pl, e.what), e.max ?? Infinity);
        pl.eclats += n;
        say(`+${ecl(n)}.`);
        break;
      }
      case 'autresAvec': {
        const got = others(t, me).filter((p) => count(t.p[p]!, e.what) > 0);
        got.forEach((p) => { t.p[p]!.eclats += e.n; });
        say(got.length ? `${got.map(who).join(', ')} gagne${got.length > 1 ? 'nt' : ''} ${ecl(e.n)}.` : 'personne d’autre n’en profite.');
        break;
      }
      case 'vol': {
        if (e.si && !test(pl, e.si, start)) { say('condition non remplie.'); break; }
        steal(pick({ k: 'joueur', options: sources() }, sources())!, e.n + loup);
        break;
      }
      case 'volChaquePlusRiche': {
        const victims = others(t, me).filter((p) => t.p[p]!.eclats > pl.eclats && open(p)); // fixées au début
        if (!victims.length) say('personne de plus riche à voler.');
        victims.forEach((p) => steal(p, 1 + loup));
        break;
      }
      case 'impot': {
        const payers = others(t, me).filter((p) => t.p[p]!.eclats >= e.min && open(p));
        payers.forEach((p) => take(t, p, me, 1));
        say(payers.length ? `${payers.map(who).join(', ')} lui donne${payers.length > 1 ? 'nt' : ''} 1 Éclat.` : 'personne ne paie.');
        break;
      }
      case 'volRecrue': {
        const of = others(t, me).filter((p) => t.p[p]!.recrues.length >= e.min && open(p));
        const [uid] = pickRecrues(of, 1);
        if (uid === undefined) { say('personne à qui voler une recrue.'); break; }
        const from = ownerOf(uid, 'recrues');
        const c = remove(t.p[from]!.recrues, uid);
        pl.recrues.push(c);
        say(`vole ${cardName(c.card)} à ${who(from)}.`);
        break;
      }
      case 'volGardien': {
        const of = others(t, me).filter((p) => t.p[p]!.gardiens.length >= e.min && open(p));
        const opts = of.flatMap((p) => t.p[p]!.gardiens.map((c) => c.uid));
        const uid = pick({ k: 'gardien', of }, opts);
        if (uid === null) { say('personne à qui voler un Gardien.'); break; }
        const from = ownerOf(uid, 'gardiens');
        const c = t.p[from]!.gardiens.find((g) => g.uid === uid)!;
        const drew = lose(t, from, uid);
        pl.gardiens.push(c);
        say(`vole ${cardName(c.card)} à ${who(from)}${drew ? `, qui pioche un Gardien` : ''}.`);
        break;
      }
      case 'defausseAdverse': {
        const of = others(t, me).filter((p) => t.p[p]!.recrues.length > 0 && open(p));
        if (!of.length) { say('aucune recrue adverse à défausser.'); break; }
        if (e.coutSoi && !yes()) { say('ne fait rien.'); break; }
        const uids = pickRecrues(of, e.n);
        if (e.coutSoi) discard(w.uid);
        say(`${uids.map(discard).join(' ; ')}.`);
        break;
      }
      case 'sacrificePour': {
        const opts = pl.recrues.filter((c) => matches(c.card, e.what)).map((c) => c.uid);
        if (!opts.length) { say('rien à défausser.'); break; }
        if (!yes()) { say('ne fait rien.'); break; }
        const uid = pick({ k: 'propre', what: e.what }, opts)!;
        const from = e.vol ? pick({ k: 'joueur', options: sources() }, sources())! : null;
        say(`${discard(uid)}.`);
        if (from) steal(from, e.vol! + loup);
        if (e.gain) { pl.eclats += e.gain; say(`+${ecl(e.gain)}.`); }
        break;
      }
      case 'clairiere': {
        if (!t.clairiere.length) { say('la clairière est vide.'); break; }
        if (pl.eclats < e.cout) { say(`il faut ${ecl(e.cout)}.`); break; }
        if (e.optionnel && !yes()) { say('ne fait rien.'); break; }
        const slot = pick({ k: 'clairiere' }, t.clairiere.map((_, j) => j))!;
        pl.eclats -= e.cout;
        const [c] = t.clairiere.splice(slot, 1);
        pl.recrues.push({ uid: t.nextUid++, card: c! });
        say(`prend ${cardName(c!)} dans la clairière${e.cout ? ` pour ${ecl(e.cout)}` : ''}.`);
        break;
      }
      case 'cueillette': {
        reform(t, random);
        const top = t.deck[0];
        if (top === undefined) { say('la pioche est vide.'); break; }
        if (REC[top]!.type !== 'bete') { say(`révèle ${cardName(top)}, qui reste sur la pioche.`); break; }
        t.deck.shift();
        pl.recrues.push({ uid: t.nextUid++, card: top });
        say(`révèle et prend ${cardName(top)}.`);
        break;
      }
      case 'rejoue':
        say('rejouera un tour complet.');
        break;
    }
  } catch (x) {
    if (x instanceof Pending) return { need: x.need };
    throw x;
  }
  return { log };
}

export const recruitCost = (t: Table, p: PlayerId): number => (hasAura(t, p, 'lanterne') ? 2 : 3);

export const sacrificeCost = (t: Table, p: PlayerId): number =>
  Math.max(1, 3 + others(t, p).filter((q) => hasAura(t, q, 'saule')).length - (hasAura(t, p, 'tortue') ? 1 : 0));

/** Action Recruter : paie, prend la carte, Roi des corbeaux des autres. */
export function recruit(t: Table, p: PlayerId, slot: number): string[] {
  const pl = t.p[p]!, cost = recruitCost(t, p);
  if (pl.eclats < cost) throw new Error(`Il te faut ${cost} Éclats pour recruter.`);
  const c = t.clairiere[slot];
  if (!Number.isInteger(slot) || c === undefined) throw new Error('Cette place de la clairière est vide.');
  pl.eclats -= cost;
  t.clairiere.splice(slot, 1);
  pl.recrues.push({ uid: t.nextUid++, card: c });
  const log = [`${who(p)} recrute ${cardName(c)} pour ${ecl(cost)}.`];
  for (const q of others(t, p).filter((x) => hasAura(t, x, 'roiCorbeaux'))) {
    t.p[q]!.eclats += 1;
    log.push(`${who(q)} — Roi des corbeaux : +1 Éclat.`);
  }
  return log;
}

export function awaken(t: Table, p: PlayerId, gardien: string, sacrifices: number[]): string[] {
  const pl = t.p[p]!, cost = sacrificeCost(t, p);
  const h = pl.main.indexOf(gardien);
  if (h < 0) throw new Error('Ce Gardien n’est pas dans ta main.');
  if (sacrifices.length !== cost || new Set(sacrifices).size !== cost || !sacrifices.every((u) => pl.recrues.some((c) => c.uid === u)))
    throw new Error(`Défausse ${cost} de tes recrues pour éveiller un Gardien.`);
  for (const u of sacrifices) t.discard.push(remove(pl.recrues, u).card);
  pl.main.splice(h, 1);
  pl.gardiens.push({ uid: t.nextUid++, card: gardien });
  return [`${who(p)} défausse ${cost} recrues et éveille ${cardName(gardien)}.`];
}

/** Perte d'un Gardien éveillé : il quitte le joueur, qui en pioche un en main si possible. Retourne s'il a pioché. */
export function lose(t: Table, p: PlayerId, uid: number): boolean {
  const pl = t.p[p]!;
  remove(pl.gardiens, uid);
  const g = t.gDeck.shift();
  if (g !== undefined) pl.main.push(g);
  return g !== undefined;
}

/** Clairière complétée à 5 ; pioche épuisée reformée depuis la défausse. */
export function refill(t: Table, random: Random): void {
  while (t.clairiere.length < 5) {
    reform(t, random);
    const c = t.deck.shift();
    if (c === undefined) return;
    t.clairiere.push(c);
  }
}

export const winners = (t: Table, order: PlayerId[]): PlayerId[] =>
  order.filter((p) => t.p[p]!.gardiens.length >= 3 && t.p[p]!.eclats >= 10);

/** Pierre levée : +1 à chaque lancer de 7. */
export function onRoll(t: Table, total: number): string[] {
  if (total !== 7) return [];
  return t.seats.filter((p) => hasAura(t, p, 'pierreLevee')).map((p) => { t.p[p]!.eclats += 1; return `${who(p)} — Pierre levée : +1 Éclat.`; });
}

/** Tisserande d'étoiles : +1 au début de son tour. */
export function onTurnStart(t: Table, p: PlayerId): string[] {
  if (!hasAura(t, p, 'tisserande')) return [];
  t.p[p]!.eclats += 1;
  return [`${who(p)} — Tisserande d’étoiles : +1 Éclat.`];
}
