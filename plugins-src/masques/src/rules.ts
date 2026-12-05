import { defineGame, z, type ActionContext, type PlayerId } from '@webgames/sdk';
import {
  act, choices, HOUSES, nextToResolve, PERSOS, place, placeOptions, top, unmask,
  type Choice, type Cortege, type Invite, type Perso, type Where,
} from './core.ts';

export type Phase = 'placement' | 'resolution' | 'fin';
export interface State {
  seats: PlayerId[]; houses: Record<string, number[]>; hands: Record<string, Invite[]>; decks: Record<string, Invite[]>; // decks : variante à 2, clé = maison
  vestiaire: Invite[]; c: Cortege; scores: Record<string, number>; out: Invite[];
  round: number; phase: Phase; first: PlayerId; placer: PlayerId | null; placedThisRound: Record<string, number[]>; // maisons déjà posées
  resolved: number[]; last: number; current: number | null; decided: boolean; // current = pile en cours ; decided = démasquage choisi
  log: string[]; nextId: number;
  gained: number; // Faveur encaissée au démasquage de la carte en cours (Complot, y compris copié)
}
export interface View {
  seats: PlayerId[]; me: PlayerId; houses: Record<string, number[]>; hand: Invite[]; deckCounts: Record<string, number>;
  cortege: { house: number; owner: PlayerId; masked: boolean; p: Perso | null; favor: number; height: number; resolved: boolean }[];
  scores: Record<string, number>; out: Invite[]; handCounts: Record<string, number>;
  round: number; phase: Phase; first: PlayerId; placer: PlayerId | null; current: number | null;
  waiting: { who: PlayerId; k: 'placer' | 'masque' | 'cible' } | null; options: Choice[];
  /** Emplacements, tous maisons confondues (une pile n'accepte que sa maison : filtrer selon la carte). */
  whereOptions: Where[];
  /** Mes maisons déjà posées cette manche. */
  placed: number[];
  winners: PlayerId[] | null; log: string[];
}

type Payload = { card?: number; where?: Where; garder?: boolean; choice?: Choice };

const ROUNDS = 6;
const NOW = 'Ce n’est pas le moment.';
const name = (p: PlayerId): string => `@{${p}}`;
const nm = (v: Invite): string => `${PERSOS[v.p].name} (${HOUSES[v.house]!.name})`;
const after = (s: State, p: PlayerId): PlayerId => s.seats[(s.seats.indexOf(p) + 1) % s.seats.length]!;
const ownerOf = (s: State, house: number): PlayerId => s.seats.find((p) => s.houses[p]!.includes(house))!;
const sameWhere = (a: Where, b: Where): boolean => JSON.stringify(a) === JSON.stringify(b);
const sameChoice = (a: Choice, b: Choice): boolean => a.target === b.target && a.copy === b.copy && a.to === b.to;

/** Choix de l'action de la pile en cours (la carte du dessus est face visible, ou vient d'être démasquée). */
const pendingChoices = (s: State): Choice[] => (s.current === null ? [] : choices(s.c, s.current, s.scores));

/** Qui doit décider maintenant, et sur quoi. */
function waiting(s: State): { who: PlayerId; k: 'placer' | 'masque' | 'cible' } | null {
  if (s.phase === 'placement') return { who: s.placer!, k: 'placer' };
  if (s.phase !== 'resolution' || s.current === null) return null;
  const v = top(s.c, s.current);
  return { who: v.owner, k: v.masked && !s.decided ? 'masque' : 'cible' };
}

/** Raison du refus, ou null si `p` peut jouer `action` maintenant. Seule source de vérité pour apply et legalActions. */
function check(s: State, p: PlayerId, action: string, a: Payload): string | null {
  if (s.phase === 'fin') return 'La partie est terminée.';
  const w = waiting(s);
  if (action === 'poser') {
    if (w?.k !== 'placer') return NOW;
    if (p !== s.placer) return 'Ce n’est pas ton tour de poser.';
    const card = s.hands[p]!.find((v) => v.id === a.card);
    if (!card) return 'Tu n’as pas cette carte.';
    if (s.placedThisRound[p]!.includes(card.house)) return 'Tu as déjà posé un invité de cette maison.';
    return placeOptions(s.c, card.house, s.round).some((o) => sameWhere(o, a.where!)) ? null : 'Tu ne peux pas poser ici.';
  }
  if (!w || w.k === 'placer') return NOW;
  if (p !== w.who) return 'Ce n’est pas à toi de décider.';
  if (action === 'masque') return w.k === 'masque' ? null : NOW;
  if (action === 'cible') {
    if (w.k === 'masque') return 'Choisis d’abord de laisser l’invité masqué ou de le démasquer.';
    const opts = pendingChoices(s);
    if (opts.length < 2) return NOW;
    return opts.some((o) => sameChoice(o, a.choice!)) ? null : 'Cette cible n’est pas possible.';
  }
  return NOW;
}

function legal(s: State, p: PlayerId): { name: string; payload: Payload }[] {
  const c: { name: string; payload: Payload }[] = [];
  for (const card of s.hands[p]!) for (const where of placeOptions(s.c, card.house, s.round)) c.push({ name: 'poser', payload: { card: card.id, where } });
  c.push({ name: 'masque', payload: { garder: true } }, { name: 'masque', payload: { garder: false } });
  for (const choice of pendingChoices(s)) c.push({ name: 'cible', payload: { choice } });
  return c.filter((x) => check(s, p, x.name, x.payload) === null);
}

/** Applique l'action de la pile `i` puis avance le curseur : suivi par identifiant, jamais par indice périmé. */
function resolveCard(s: State, i: number, ch: Choice, gained: number): void {
  const v = top(s.c, i);
  const before = s.c.slice();
  const env = { c: s.c, scores: s.scores, out: s.out, ally: (a: number, b: number) => ownerOf(s, a) === ownerOf(s, b), leftAt: undefined as number | undefined };
  s.log.push(...act(env, i, ch, gained));
  s.resolved.push(v.id);
  const k = s.c.findIndex((pile) => pile.at(-1) === v);
  if (k >= 0) s.last = k;
  else if (s.c.includes(before[i]!)) s.last = s.c.indexOf(before[i]!); // la carte dessous est découverte : elle est résolue juste après
  else s.last = env.leftAt ?? i; // piles restées à sa gauche quand elle est partie
}

/** Enchaîne les résolutions sans décision, jusqu'à la prochaine décision ou la fin de la manche. */
function advance(s: State): void {
  for (;;) {
    s.decided = false; s.gained = 0;
    s.current = nextToResolve(s.c, s.resolved, s.last);
    if (s.current === null) return endRound(s);
    const v = top(s.c, s.current);
    if (v.masked) return;
    const opts = choices(s.c, s.current, s.scores);
    if (opts.length > 1) return;
    if (opts.length === 0) { s.log.push(`${nm(v)} n’a aucun effet.`); s.resolved.push(v.id); s.last = s.current; continue; }
    resolveCard(s, s.current, opts[0]!, 0);
  }
}

function endRound(s: State): void {
  s.current = null;
  s.log.push(`Fin de la manche ${s.round}.`);
  if (s.round >= ROUNDS) { s.phase = 'fin'; s.log.push('Le bal est terminé.'); return; }
  s.round++;
  s.first = after(s, s.first);
  s.placer = s.first;
  s.phase = 'placement';
  s.placedThisRound = Object.fromEntries(s.seats.map((p) => [p, []]));
  s.resolved = []; s.last = 0;
  for (const h of Object.keys(s.decks)) {
    const card = s.decks[h]!.shift();
    if (card) s.hands[card.owner]!.push(card);
  }
  s.log.push(`Manche ${s.round} : ${name(s.first)} pose en premier.`);
}

const sync = (s: State, ctx: ActionContext): void => {
  const w = waiting(s);
  ctx.setActive(w ? [w.who] : []);
};
const guard = (s: State, ctx: ActionContext, action: string, a: Payload): void => {
  const why = check(s, ctx.player, action, a);
  if (why) ctx.invalid(why);
};

const whereSchema = z.discriminatedUnion('k', [
  z.object({ k: z.literal('gauche') }), z.object({ k: z.literal('droite') }), z.object({ k: z.literal('centre') }),
  z.object({ k: z.literal('pile'), i: z.number().int() }),
]);
const idx = z.number().int().optional();

const PERSO_IDS = Object.keys(PERSOS) as Perso[];

export default defineGame({
  setup(ctx): State {
    const seats = [...ctx.players];
    const two = seats.length === 2;
    const houses: Record<string, number[]> = Object.fromEntries(seats.map((p, i) => [p, two ? [i, i + 2] : [i]]));
    const s: State = {
      seats, houses, hands: Object.fromEntries(seats.map((p) => [p, []])), decks: {}, vestiaire: [], c: [],
      scores: Object.fromEntries(seats.map((p) => [p, 1])), out: [], round: 1, phase: 'placement',
      first: ctx.random.pick(seats), placer: null, placedThisRound: Object.fromEntries(seats.map((p) => [p, []])),
      resolved: [], last: 0, current: null, decided: false, log: [], nextId: 0, gained: 0,
    };
    for (const p of seats) {
      for (const house of houses[p]!) {
        const cards = ctx.random.shuffle(PERSO_IDS.map((perso): Invite => ({ id: s.nextId++, p: perso, house, owner: p, masked: false, favor: 0 })));
        s.vestiaire.push(...cards.splice(0, 3));
        if (two) { s.hands[p]!.push(...cards.splice(0, 2)); s.decks[String(house)] = cards; } else s.hands[p]!.push(...cards);
      }
    }
    s.placer = s.first;
    s.log.push(`Le bal commence : ${name(s.first)} pose en premier.`);
    ctx.setActive([s.first]);
    return s;
  },
  actions: {
    poser: {
      schema: z.object({ card: z.number().int(), where: whereSchema }),
      apply(s, a, ctx) {
        guard(s, ctx, 'poser', a);
        const p = ctx.player;
        const hand = s.hands[p]!;
        const card = hand.splice(hand.findIndex((v) => v.id === a.card), 1)[0]!;
        card.masked = true; card.favor = 0;
        place(s.c, card, a.where);
        s.placedThisRound[p]!.push(card.house);
        s.log.push(`${name(p)} pose un invité masqué (${HOUSES[card.house]!.name}).`);
        if (s.placedThisRound[p]!.length === s.houses[p]!.length) {
          const next = after(s, p);
          if (next === s.first) { s.phase = 'resolution'; s.placer = null; s.log.push('Résolution : le cortège est parcouru de gauche à droite.'); advance(s); }
          else s.placer = next;
        }
        sync(s, ctx);
      },
    },
    masque: {
      schema: z.object({ garder: z.boolean() }),
      apply(s, a, ctx) {
        guard(s, ctx, 'masque', a);
        const i = s.current!;
        const v = top(s.c, i);
        if (a.garder) {
          v.favor++;
          s.log.push(`${name(v.owner)} laisse un invité masqué (${HOUSES[v.house]!.name}) : +1 Faveur posée dessus.`);
          s.resolved.push(v.id); s.last = i;
        } else {
          const gained = unmask(s, i);
          s.decided = true; s.gained = gained;
          s.log.push(`${name(v.owner)} démasque ${nm(v)}${gained ? ` et prend ${gained} Faveur` : ''}.`);
          const opts = pendingChoices(s);
          if (opts.length === 0) { s.log.push(`${nm(v)} n’a aucun effet.`); s.resolved.push(v.id); s.last = i; }
          else if (opts.length === 1) resolveCard(s, i, opts[0]!, gained);
          else return sync(s, ctx);
        }
        advance(s);
        sync(s, ctx);
      },
    },
    cible: {
      schema: z.object({ choice: z.object({ target: idx, copy: idx, to: idx }) }),
      apply(s, a, ctx) {
        guard(s, ctx, 'cible', a);
        resolveCard(s, s.current!, a.choice, s.gained);
        advance(s);
        sync(s, ctx);
      },
    },
  },
  playerView(s, me): View {
    const w = waiting(s);
    return {
      seats: s.seats, me, houses: s.houses, hand: s.hands[me] ?? [],
      deckCounts: Object.fromEntries(Object.entries(s.decks).map(([h, d]) => [h, d.length])),
      cortege: s.c.map((pile) => {
        const v = pile.at(-1)!;
        return { house: v.house, owner: v.owner, masked: v.masked, p: !v.masked || v.owner === me ? v.p : null, favor: v.favor, height: pile.length, resolved: s.resolved.includes(v.id) };
      }),
      scores: s.scores, out: s.out, handCounts: Object.fromEntries(s.seats.map((p) => [p, s.hands[p]!.length])),
      round: s.round, phase: s.phase, first: s.first, placer: s.placer, current: s.current, waiting: w,
      options: w?.k === 'cible' && w.who === me && pendingChoices(s).length > 1 ? pendingChoices(s) : [],
      placed: s.placedThisRound[me] ?? [],
      whereOptions: w?.k === 'placer' && w.who === me
        ? s.houses[me]!.filter((h) => !s.placedThisRound[me]!.includes(h)).flatMap((h) => placeOptions(s.c, h, s.round))
          .filter((o, k, all) => all.findIndex((x) => sameWhere(x, o)) === k)
        : [],
      winners: winners(s), log: s.log.slice(-80),
    };
  },
  endIf: (s) => { const w = winners(s); return w ? { winners: w, scores: s.scores } : undefined; },
  // Exhaustif : chaque candidat passe par `check`, la même fonction que `apply`.
  legalActions: (s, p) => (waiting(s)?.who === p ? legal(s, p) : []),
});

/** Faveur max, puis cartes dans le cortège (piles comprises), puis partage. */
function winners(s: State): PlayerId[] | null {
  if (s.phase !== 'fin') return null;
  const cards = (p: PlayerId) => s.c.reduce((n, pile) => n + pile.filter((v) => v.owner === p).length, 0);
  const keep = (list: PlayerId[], f: (p: PlayerId) => number) => { const m = Math.max(...list.map(f)); return list.filter((p) => f(p) === m); };
  return keep(keep(s.seats, (p) => s.scores[p]!), cards);
}
