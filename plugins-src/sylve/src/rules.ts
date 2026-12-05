import { defineGame, z, type ActionContext, type PlayerId, type Random } from '@webgames/sdk';
import { FOYERS, GARDIENS, recruitDeck } from './cards.ts';
import {
  awaken, cardName, effectsOf, onRoll, onTurnStart, recruit, recruitCost, refill, resolve, sacrificeCost, stillOwned,
  wakeQueue, winners, type Need, type Owned, type Table, type Wake,
} from './core.ts';

export interface State {
  t: Table; turn: PlayerId; rolled: boolean; recruited: boolean; awoke: boolean; dice: [number, number] | null;
  /** Éveils restant à résoudre ; queue[0] est en cours, à son effet `effect`, avec les réponses `answers` déjà données. */
  queue: Wake[]; effect: number; answers: unknown[]; pending: { who: PlayerId; need: Need } | null;
  /** Tours bonus du Chêne ancien encore dus au joueur du tour ; onlyActive : on est dans un tel tour. */
  replays: number; onlyActive: boolean;
  /** deck[0] a été révélé par la Cueilleuse et y est resté : visible de tous jusqu'à ce qu'il quitte la pioche. */
  revealed: boolean;
  winners: PlayerId[] | null; log: string[];
}
export interface View {
  seats: PlayerId[]; me: PlayerId; turn: PlayerId; rolled: boolean; recruited: boolean; awoke: boolean; dice: [number, number] | null;
  players: Record<string, { eclats: number; foyers: Owned[]; recrues: Owned[]; gardiens: Owned[]; mainCount: number }>;
  main: string[]; clairiere: string[]; deckCount: number; deckTop: string | null; discard: string[]; discardCount: number; gDeckCount: number;
  queue: Wake[]; pending: { who: PlayerId; need: Need } | null; recruitCost: number; sacrificeCost: number;
  replays: number; onlyActive: boolean; winners: PlayerId[] | null; log: string[];
}

type Payload = { slot?: number; gardien?: string; sacrifices?: number[]; choice?: unknown };

const who = (p: PlayerId) => `@{${p}}`;
const order = (s: State) => { const i = s.t.seats.indexOf(s.turn); return [...s.t.seats.slice(i), ...s.t.seats.slice(0, i)]; };
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
/** Les effets à choix n'utilisent jamais le hasard (seule la Cueilleuse le fait, sans choix). */
const NO_RANDOM = new Proxy({}, { get: () => { throw new Error('hasard indisponible'); } }) as Random;

/** Victoire (vérifiée après chaque effet et chaque action) : en cas d'égalité, le premier depuis l'actif, sens horaire. */
function won(s: State): boolean {
  const w = winners(s.t, order(s))[0];
  if (w === undefined) return false;
  s.winners = [w]; s.pending = null;
  s.log.push(`${who(w)} remporte la partie !`);
  return true;
}

/** Résout la file jusqu'au premier choix manquant, ou jusqu'au bout. */
function advance(s: State, random: Random): void {
  while (s.queue.length) {
    const w = s.queue[0]!;
    if (s.effect === 0 && !stillOwned(s.t, w)) {
      s.log.push(`${who(w.owner)} — ${cardName(w.card)} n’est plus en jeu : il ne s’éveille pas.`);
      s.queue.shift();
      continue;
    }
    const kind = effectsOf(w.card)[s.effect]?.k, had = s.t.p[w.owner]!.recrues.length;
    const r = resolve(s.t, w, s.effect, s.answers, random); // même objet Wake : resolve y garde ses Éclats de départ
    if ('need' in r) { s.pending = { who: w.owner, need: r.need }; return; }
    s.log.push(...r.log);
    if (kind === 'rejoue') s.replays++;
    if (kind === 'cueillette') s.revealed = s.t.deck.length > 0 && s.t.p[w.owner]!.recrues.length === had; // pas prise : reste visible
    s.pending = null; s.answers = [];
    if (++s.effect >= effectsOf(w.card).length) { s.queue.shift(); s.effect = 0; }
    if (won(s)) return;
  }
}

/** Raison du refus, ou null si `p` peut jouer `name` maintenant. Seule source de vérité pour apply et legalActions. */
function check(s: State, p: PlayerId, name: string, a: Payload): string | null {
  if (s.winners) return 'La partie est terminée.';
  if (s.pending) {
    if (name !== 'choisir') return 'Un choix est en attente.';
    if (p !== s.pending.who) return 'Ce n’est pas à toi de choisir.';
    try {
      resolve(clone(s.t), clone(s.queue[0]!), s.effect, [...s.answers, a.choice], NO_RANDOM);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  }
  if (name === 'choisir') return 'Aucun choix en attente.';
  if (p !== s.turn) return 'Ce n’est pas ton tour.';
  const pl = s.t.p[p]!;
  switch (name) {
    case 'lancer': return s.rolled ? 'Tu as déjà lancé les dés.' : null;
    case 'finir': return s.rolled ? null : 'Lance d’abord les dés.';
    case 'recruter': {
      if (s.recruited) return 'Tu as déjà recruté ce tour-ci.';
      const cost = recruitCost(s.t, p);
      if (pl.eclats < cost) return `Il te faut ${cost} Éclats pour recruter.`;
      return Number.isInteger(a.slot) && s.t.clairiere[a.slot!] !== undefined ? null : 'Cette place de la clairière est vide.';
    }
    case 'eveiller': {
      if (s.awoke) return 'Tu as déjà éveillé un Gardien ce tour-ci.';
      if (!pl.main.includes(a.gardien!)) return 'Ce Gardien n’est pas dans ta main.';
      const cost = sacrificeCost(s.t, p), sac = a.sacrifices!;
      return sac.length === cost && new Set(sac).size === cost && sac.every((u) => pl.recrues.some((c) => c.uid === u))
        ? null : `Défausse ${cost} de tes recrues pour éveiller un Gardien.`;
    }
  }
  return 'Action inconnue.';
}

/** Sous-ensembles croissants de `k` éléments (une seule écriture par ensemble : l'ordre ne compte pas). */
const combos = (xs: number[], k: number): number[][] =>
  k === 0 ? [[]] : xs.flatMap((x, i) => combos(xs.slice(i + 1), k - 1).map((c) => [x, ...c]));

function answers(s: State, need: Need): unknown[] {
  const of = (ps: PlayerId[], f: 'recrues' | 'gardiens') => ps.flatMap((p) => s.t.p[p]![f].map((c) => c.uid)).sort((a, b) => a - b);
  switch (need.k) {
    case 'joueur': return need.options;
    case 'oui': return [true, false];
    case 'clairiere': return s.t.clairiere.map((_, i) => i);
    case 'propre': return s.t.p[s.pending!.who]!.recrues.map((c) => c.uid);
    case 'gardien': return of(need.of, 'gardiens');
    case 'recrues': { const u = of(need.of, 'recrues'); return Array.from({ length: need.n }, (_, k) => combos(u, k + 1)).flat(); }
  }
}

function legal(s: State, p: PlayerId): { name: string; payload: Payload }[] {
  const c: { name: string; payload: Payload }[] = [];
  if (s.pending) for (const choice of answers(s, s.pending.need)) c.push({ name: 'choisir', payload: { choice } });
  else {
    const pl = s.t.p[p]!;
    c.push({ name: 'lancer', payload: {} }, { name: 'finir', payload: {} });
    s.t.clairiere.forEach((_, slot) => c.push({ name: 'recruter', payload: { slot } }));
    if (!s.awoke) {
      const sets = combos(pl.recrues.map((r) => r.uid).sort((a, b) => a - b), sacrificeCost(s.t, p));
      for (const gardien of new Set(pl.main)) for (const sacrifices of sets) c.push({ name: 'eveiller', payload: { gardien, sacrifices } });
    }
  }
  return c.filter((x) => check(s, p, x.name, x.payload) === null);
}

const guard = (s: State, ctx: ActionContext, name: string, a: Payload): void => {
  const why = check(s, ctx.player, name, a);
  if (why) ctx.invalid(why);
};
const LOG = 200;
const sync = (s: State, ctx: ActionContext): void => {
  if (s.log.length > LOG) s.log.splice(0, s.log.length - LOG);
  ctx.setActive(s.winners ? [] : [s.pending?.who ?? s.turn]);
};

function startTurn(s: State): void {
  Object.assign(s, { rolled: false, recruited: false, awoke: false, dice: null, queue: [], effect: 0, answers: [] });
  s.log.push(s.onlyActive ? `${who(s.turn)} rejoue un tour (Chêne ancien).` : `Tour de ${who(s.turn)}.`);
  s.log.push(...onTurnStart(s.t, s.turn));
  won(s);
}

export default defineGame({
  setup(ctx): State {
    const seats = [...ctx.players];
    const foyers = ctx.random.shuffle(FOYERS.map((f) => f.id));
    const gDeck = ctx.random.shuffle(GARDIENS.map((g) => g.id));
    const t: Table = { seats, p: {}, deck: ctx.random.shuffle(recruitDeck()), discard: [], gDeck, clairiere: [], nextUid: 1 };
    for (const p of seats) {
      t.p[p] = {
        eclats: 5, recrues: [], gardiens: [], main: gDeck.splice(0, 3),
        foyers: foyers.splice(0, seats.length === 2 ? 2 : 1).map((card) => ({ uid: t.nextUid++, card })),
      };
    }
    refill(t, ctx.random);
    const s: State = {
      t, turn: ctx.random.pick(seats), rolled: false, recruited: false, awoke: false, dice: null,
      queue: [], effect: 0, answers: [], pending: null, replays: 0, onlyActive: false, revealed: false, winners: null, log: ['Le bosquet s’éveille.'],
    };
    startTurn(s);
    ctx.setActive([s.turn]);
    return s;
  },
  actions: {
    lancer: {
      schema: z.object({}),
      apply(s, a, ctx) {
        guard(s, ctx, 'lancer', a);
        const dice: [number, number] = [ctx.random.int(6) + 1, ctx.random.int(6) + 1];
        const total = dice[0] + dice[1];
        Object.assign(s, { dice, rolled: true, effect: 0, answers: [] });
        s.log.push(`${who(s.turn)} lance les dés : ${dice[0]} + ${dice[1]} = ${total}.`, ...onRoll(s.t, total));
        if (!won(s)) {
          s.queue = wakeQueue(s.t, s.turn, total, s.onlyActive);
          advance(s, ctx.random);
        }
        sync(s, ctx);
      },
    },
    choisir: {
      schema: z.object({ choice: z.union([z.string(), z.boolean(), z.number(), z.array(z.number())]) }),
      apply(s, a, ctx) {
        guard(s, ctx, 'choisir', a);
        s.answers.push(a.choice);
        advance(s, ctx.random);
        sync(s, ctx);
      },
    },
    recruter: {
      schema: z.object({ slot: z.number().int() }),
      apply(s, a, ctx) {
        guard(s, ctx, 'recruter', a);
        s.log.push(...recruit(s.t, ctx.player, a.slot));
        s.recruited = true;
        won(s);
        sync(s, ctx);
      },
    },
    eveiller: {
      schema: z.object({ gardien: z.string(), sacrifices: z.array(z.number().int()) }),
      apply(s, a, ctx) {
        guard(s, ctx, 'eveiller', a);
        s.log.push(...awaken(s.t, ctx.player, a.gardien, a.sacrifices));
        s.awoke = true;
        won(s);
        sync(s, ctx);
      },
    },
    finir: {
      schema: z.object({}),
      apply(s, a, ctx) {
        guard(s, ctx, 'finir', a);
        if (s.t.clairiere.length < 5) s.revealed = false; // la clairière pioche d'abord la carte du dessus
        refill(s.t, ctx.random);
        s.onlyActive = s.replays > 0;
        if (s.onlyActive) s.replays--;
        else s.turn = ctx.nextPlayer(s.turn);
        startTurn(s);
        sync(s, ctx);
      },
    },
  },
  playerView(s, me): View {
    const t = s.t;
    return {
      seats: t.seats, me, turn: s.turn, rolled: s.rolled, recruited: s.recruited, awoke: s.awoke, dice: s.dice,
      players: Object.fromEntries(t.seats.map((p) => {
        const pl = t.p[p]!;
        return [p, { eclats: pl.eclats, foyers: pl.foyers, recrues: pl.recrues, gardiens: pl.gardiens, mainCount: pl.main.length }];
      })),
      main: t.p[me]?.main ?? [], clairiere: t.clairiere, deckCount: t.deck.length, deckTop: s.revealed ? t.deck[0] ?? null : null, discard: t.discard, discardCount: t.discard.length,
      gDeckCount: t.gDeck.length, queue: s.queue, pending: s.pending,
      recruitCost: t.p[me] ? recruitCost(t, me) : 3, sacrificeCost: t.p[me] ? sacrificeCost(t, me) : 3,
      replays: s.replays, onlyActive: s.onlyActive, winners: s.winners, log: s.log.slice(-80),
    };
  },
  endIf: (s) => (s.winners ? { winners: s.winners } : undefined),
  // Exhaustif : chaque candidat passe par `check`, la même fonction que `apply`.
  legalActions: (s, p) => (!s.winners && (s.pending?.who ?? s.turn) === p ? legal(s, p) : []),
});
