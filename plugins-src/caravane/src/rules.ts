import { defineGame, z, type ActionContext, type ActionIntent, type PlayerId } from '@webgames/sdk';
import {
  cardName, deal, deck, lanternAllowed, lanternOptions, passTargets, playable, playFromPiles, sameCard, settleTrick, suitName,
  trickWinner, visible, type Card, type Contract, type Lantern, type LanternPos, type Outcome, type Pile, type Seat, type Trick,
} from './core.ts';
import { MISSIONS, type Mission, type Rule } from './missions.ts';

export type Phase = 'route' | 'designation' | 'repartition' | 'plis' | 'fin';
type Dir = 'gauche' | 'droite';
export interface Round {
  mission: number; seats: Seat[]; chef: PlayerId; hands: Record<PlayerId, Card[]>; piles: Pile[]; totalTricks: number;
  contracts: Contract[]; souffrant: Seat | null; porteur: Seat | null;
  turn: Seat | null; offer: number | null; answers: Record<PlayerId, boolean | null>; // répartition
  tricks: Trick[]; trick: Trick | null; // plis terminés ; pli en cours
  lanterns: Record<PlayerId, Lantern | null>;
  distress: { dir: Dir; accepted: PlayerId[]; given: Record<PlayerId, Card>; done: boolean } | null; // given jamais envoyé
  log: string[]; outcome: Outcome | null;
}
export interface State {
  phase: Phase; won: number[]; attempts: Record<string, number>; // clé = n° d'étape
  round: Round | null; ended: boolean; players: PlayerId[];
}
export interface View {
  phase: Phase; won: number[]; unlocked: number[]; attempts: Record<string, number>;
  mission: number | null; seats: Seat[]; chef: PlayerId | null; me: PlayerId;
  hand: Card[]; handCounts: Record<string, number>; fantome: { piles: { top: Card; hidden: boolean }[] } | null; // hidden : une carte (jamais montrée) dessous
  contracts: Contract[]; souffrant: Seat | null; porteur: Seat | null;
  draft: { turn: Seat | null; offer: number | null; answers: Record<PlayerId, boolean | null> } | null;
  trick: Trick | null; lastTrick: Trick | null; wins: Record<string, number>; trickNo: number; totalTricks: number;
  lanterns: Record<PlayerId, (Lantern & { played: boolean }) | 'disponible'>; // played : la carte montrée a quitté la main
  distress: { dir: Dir; accepted: PlayerId[]; chosen: PlayerId[]; done: boolean } | null;
  canLantern: boolean; canDistress: boolean;
  log: string[]; outcome: Outcome | null;
}

const NOW = 'Ce n’est pas le moment.';
const TURN = 'Ce n’est pas ton tour.';
const GOODS = ['safran', 'indigo', 'the', 'sel'] as const;
const POS: (LanternPos | null)[] = ['haut', 'milieu', 'bas', null];

const name = (s: Seat): string => (s === 'fantome' ? 'Fantôme' : `@{${s}}`);
const missionOf = (r: Round): Mission => MISSIONS[r.mission - 1]!;
const rule = (r: Round, k: Rule['k']): Rule | undefined => missionOf(r).rules.find((x) => x.k === k);
const humans = (r: Round): PlayerId[] => r.seats.filter((x) => x !== 'fantome');
const holds = (cards: Card[], c: Card): boolean => cards.some((x) => sameCard(x, c));
const unlocked = (won: number[]): number[] => MISSIONS.map((m) => m.n).filter((n) => n === 1 || won.includes(n) || won.includes(n - 1));
const pending = (r: Round): boolean => r.distress !== null && !r.distress.done;
const canTake = (r: Round, seat: Seat): boolean => seat !== r.souffrant && !(rule(r, 'chefSansRien') && seat === r.chef);
const toPlay = (r: Round): Seat | null =>
  r.trick ? r.seats[(r.seats.indexOf(r.trick.leader) + r.trick.plays.length) % r.seats.length]! : null;
const respondents = (r: Round): PlayerId[] => humans(r).filter((p) => p !== r.chef);

function nextTaker(r: Round, from: Seat, self: boolean): Seat | null {
  const i = r.seats.indexOf(from);
  for (let k = self ? 0 : 1; k <= r.seats.length; k++) {
    const seat = r.seats[(i + k) % r.seats.length]!;
    if (canTake(r, seat)) return seat;
  }
  return null;
}

type Payload = {
  mission?: number; role?: 'souffrant' | 'porteur'; seat?: string; contract?: number; pourFantome?: true;
  oui?: boolean; card?: Card; pos?: LanternPos | null; dir?: Dir;
};

/** Raison du refus, ou null si `p` peut jouer `action` maintenant. Seule source de vérité pour apply et legalActions. */
function check(s: State, p: PlayerId, action: string, a: Payload): string | null {
  if (s.ended) return NOW;
  if (action === 'partir') return s.phase !== 'route' ? NOW : unlocked(s.won).includes(a.mission!) ? null : 'Cette étape n’est pas débloquée.';
  if (action === 'terminer') return s.phase === 'route' ? null : NOW;
  if (action === 'continuer') return s.phase === 'fin' ? null : NOW;
  const r = s.round;
  if (!r) return NOW;
  const contract = a.contract === undefined ? undefined : r.contracts[a.contract];
  const free = (): string | null => (!contract ? 'Contrat inconnu.' : contract.owner !== null ? 'Ce contrat est déjà pris.' : null);
  const decide = !!rule(r, 'chefDecide');
  const d = r.distress;
  switch (action) {
    case 'designer': {
      if (s.phase !== 'designation') return NOW;
      if (p !== r.chef) return 'Seul le chef désigne.';
      if (!r.seats.includes(a.seat!)) return 'Voyageur inconnu.';
      if (a.role === 'souffrant') {
        if (!rule(r, 'souffrant') || r.souffrant !== null) return 'Pas de voyageur souffrant à désigner.';
        return a.seat === r.chef ? 'Le chef ne peut pas être souffrant.' : null;
      }
      return rule(r, 'premierEtDernier') && r.porteur === null ? null : 'Pas de porteur à désigner.';
    }
    case 'prendre': {
      if (s.phase !== 'repartition' || decide) return NOW;
      if (r.turn === 'fantome') {
        if (p !== r.chef) return TURN;
        if (!a.pourFantome) return 'Choisis pour le fantôme.';
      } else if (p !== r.turn || a.pourFantome) return TURN;
      return free();
    }
    case 'proposer':
      if (s.phase !== 'repartition' || !decide) return NOW;
      if (p !== r.chef) return 'Seul le chef propose.';
      return r.offer !== null ? 'Un contrat est déjà proposé.' : free();
    case 'repondre':
      if (s.phase !== 'repartition' || !decide || r.offer === null || !respondents(r).includes(p)) return NOW;
      return r.answers[p] !== null ? 'Tu as déjà répondu.' : null;
    case 'attribuer':
      if (s.phase !== 'repartition' || !decide || r.offer === null) return NOW;
      if (p !== r.chef) return 'Seul le chef attribue.';
      if (a.contract !== r.offer) return 'Attribue le contrat proposé.';
      if (respondents(r).some((q) => r.answers[q] === null)) return 'Tout le monde n’a pas encore répondu.';
      if (!r.seats.includes(a.seat!)) return 'Voyageur inconnu.';
      return canTake(r, a.seat!) ? null : `${name(a.seat!)} ne peut pas prendre de contrat.`;
    case 'jouer': {
      if (s.phase !== 'plis' || !r.trick) return NOW;
      if (pending(r)) return 'Un feu de détresse est en cours.';
      const t = toPlay(r)!;
      const led = r.trick.plays[0]?.card.s ?? null;
      const card = a.card!;
      if (t === 'fantome') {
        if (p !== r.chef) return TURN;
        if (!a.pourFantome) return 'C’est au fantôme de jouer.';
        const vis = visible(r.piles);
        if (!holds(vis, card)) return 'Le fantôme ne montre pas cette carte.';
        return holds(playable(vis, led), card) ? null : `Le fantôme doit fournir ${suitName(led!)}.`;
      }
      if (p !== t || a.pourFantome) return TURN;
      const hand = r.hands[p]!;
      if (!holds(hand, card)) return 'Tu n’as pas cette carte.';
      return holds(playable(hand, led), card) ? null : `Tu dois fournir ${suitName(led!)}.`;
    }
    case 'lanterne': {
      if (s.phase !== 'plis' || !r.trick || r.trick.plays.length) return 'La lanterne se lève avant la première carte du pli.';
      if (pending(r)) return 'Un feu de détresse est en cours.';
      if (r.lanterns[p]) return 'Ta lanterne a déjà servi.';
      if (!lanternAllowed(missionOf(r), r.tricks.length)) {
        return `Aucune lanterne avant le ${(rule(r, 'silenceAvant') as { n: number }).n}e pli.`;
      }
      const hand = r.hands[p]!;
      const card = a.card!;
      if (!holds(hand, card)) return 'Tu n’as pas cette carte.';
      if (card.s === 'etoile') return 'On ne montre pas une étoile.';
      if (rule(r, 'ventDeSable')) return a.pos === null ? null : 'Vent de sable : la lanterne se lève sans position.';
      return a.pos && lanternOptions(hand, card).includes(a.pos) ? null : 'Cette position n’est pas vraie.';
    }
    case 'feu':
      if (s.phase !== 'plis' || !r.trick || r.tricks.length || r.trick.plays.length) return 'Le feu s’allume avant la première carte.';
      if (rule(r, 'sansFeu')) return 'Feu de détresse interdit à cette étape.';
      if (d?.done) return 'Le feu de détresse a déjà été allumé.';
      if (d) return 'Un feu est déjà proposé.';
      return Object.values(r.lanterns).some((l) => l) ? 'Une lanterne est déjà levée.' : null;
    case 'accepter':
    case 'refuser':
      if (s.phase !== 'plis' || !d || d.done || d.accepted.length === humans(r).length) return NOW;
      return d.accepted.includes(p) ? 'Tu as déjà accepté.' : null;
    case 'ceder': {
      if (s.phase !== 'plis' || !d || d.done || d.accepted.length < humans(r).length) return NOW;
      if (d.given[p]) return 'Tu as déjà choisi.';
      if (!holds(r.hands[p]!, a.card!)) return 'Tu n’as pas cette carte.';
      return a.card!.s === 'etoile' ? 'On ne cède pas une étoile.' : null;
    }
  }
  return NOW;
}

function legal(s: State, p: PlayerId): ActionIntent[] {
  const c: ActionIntent[] = [];
  const add = (name: string, payload: Payload): void => { c.push({ name, payload }); };
  const r = s.round;
  if (s.phase === 'route') {
    for (const mission of unlocked(s.won)) add('partir', { mission });
    add('terminer', {});
  } else if (s.phase === 'fin') add('continuer', {});
  else if (r && s.phase === 'designation') {
    for (const seat of r.seats) for (const role of ['souffrant', 'porteur'] as const) add('designer', { role, seat });
  } else if (r && s.phase === 'repartition') {
    r.contracts.forEach((_, contract) => {
      add('prendre', { contract }); add('prendre', { contract, pourFantome: true }); add('proposer', { contract });
      for (const seat of r.seats) add('attribuer', { contract, seat });
    });
    add('repondre', { oui: true }); add('repondre', { oui: false });
  } else if (r && s.phase === 'plis') {
    const hand = r.hands[p] ?? [];
    for (const card of hand) {
      add('jouer', { card }); add('ceder', { card });
      for (const pos of POS) add('lanterne', { card, pos });
    }
    for (const card of visible(r.piles)) add('jouer', { card, pourFantome: true });
    add('feu', { dir: 'gauche' }); add('feu', { dir: 'droite' }); add('accepter', {}); add('refuser', {});
  }
  return c.filter((x) => check(s, p, x.name, x.payload as Payload) === null);
}

const sync = (s: State, ctx: ActionContext): void => ctx.setActive(ctx.players.filter((p) => legal(s, p).length > 0));

function guard(s: State, ctx: ActionContext, action: string, a: Payload): Round {
  const why = check(s, ctx.player, action, a);
  if (why) ctx.invalid(why);
  return s.round!;
}

function enterRepartition(s: State, r: Round): void {
  s.phase = 'repartition';
  r.turn = rule(r, 'chefDecide') ? null : nextTaker(r, r.chef, true);
}

function afterDraft(s: State, r: Round): void {
  if (r.contracts.some((c) => c.owner === null)) return;
  s.phase = 'plis';
  r.turn = null;
  r.trick = { leader: r.chef, plays: [], winner: null };
}

const card = z.object({ s: z.enum(['safran', 'indigo', 'the', 'sel', 'etoile']), v: z.number().int() });
const pf = z.literal(true).optional();

export function roundView(s: State, me: PlayerId): View {
  const r = s.round;
  const base = { phase: s.phase, won: s.won, unlocked: unlocked(s.won), attempts: s.attempts, me };
  if (!r) {
    return {
      ...base, mission: null, seats: [], chef: null, hand: [], handCounts: {}, fantome: null, contracts: [], souffrant: null,
      porteur: null, draft: null, trick: null, lastTrick: null, wins: {}, trickNo: 0, totalTricks: 0, lanterns: {}, distress: null,
      canLantern: false, canDistress: false, log: [], outcome: null,
    };
  }
  const d = r.distress;
  const mine = legal(s, me);
  return {
    ...base,
    mission: r.mission, seats: r.seats, chef: r.chef,
    hand: r.hands[me] ?? [],
    handCounts: Object.fromEntries(humans(r).map((p) => [p, r.hands[p]!.length])),
    fantome: r.seats.includes('fantome') ? { piles: r.piles.flatMap((x) => (x.top ? [{ top: x.top, hidden: x.under !== null }] : [])) } : null,
    contracts: r.contracts, souffrant: r.souffrant, porteur: r.porteur,
    draft: s.phase === 'repartition' ? { turn: r.turn, offer: r.offer, answers: r.answers } : null,
    trick: r.trick, lastTrick: r.tricks.at(-1) ?? null,
    wins: Object.fromEntries(r.seats.map((x) => [x, r.tricks.filter((t) => t.winner === x).length])),
    trickNo: r.tricks.length + (r.trick ? 1 : 0), totalTricks: r.totalTricks,
    lanterns: Object.fromEntries(humans(r).map((p) => {
      const l = r.lanterns[p];
      return [p, l ? { ...l, played: !holds(r.hands[p]!, l.card) } : 'disponible'];
    })),
    distress: d && { dir: d.dir, accepted: d.accepted, chosen: d.done ? humans(r) : Object.keys(d.given), done: d.done },
    canLantern: mine.some((x) => x.name === 'lanterne'),
    canDistress: mine.some((x) => x.name === 'feu'),
    log: r.log, outcome: r.outcome,
  };
}

export default defineGame({
  setup(ctx): State {
    ctx.setActive(ctx.players);
    return { phase: 'route', won: [], attempts: {}, round: null, ended: false, players: [...ctx.players] };
  },
  actions: {
    partir: {
      schema: z.object({ mission: z.number().int() }),
      apply(s, a, ctx) {
        guard(s, ctx, 'partir', a);
        const m = MISSIONS[a.mission - 1]!;
        s.attempts[String(m.n)] = (s.attempts[String(m.n)] ?? 0) + 1;
        const d = deal(s.players, ctx.random);
        const goods = ctx.random.shuffle(deck().filter((c) => (GOODS as readonly string[]).includes(c.s))).slice(0, m.contracts);
        const r: Round = {
          mission: m.n, seats: d.seats, chef: d.chef, hands: d.hands, piles: d.piles, totalTricks: d.tricks,
          contracts: goods.map((c, i) => ({ card: c, token: m.tokens[i] ?? null, owner: null, doneAt: null })),
          souffrant: null, porteur: null, turn: null, offer: null, answers: {}, tricks: [], trick: null,
          lanterns: Object.fromEntries(s.players.map((p) => [p, null])), distress: null, log: [], outcome: null,
        };
        s.round = r;
        if (rule(r, 'souffrant') || rule(r, 'premierEtDernier')) s.phase = 'designation';
        else enterRepartition(s, r);
        sync(s, ctx);
      },
    },
    designer: {
      schema: z.object({ role: z.enum(['souffrant', 'porteur']), seat: z.string() }),
      apply(s, a, ctx) {
        const r = guard(s, ctx, 'designer', a);
        r[a.role] = a.seat;
        r.log.push(a.role === 'souffrant' ? `${name(a.seat)} est désigné voyageur souffrant.` : `${name(a.seat)} doit remporter le premier et le dernier pli.`);
        if (!(rule(r, 'souffrant') && r.souffrant === null) && !(rule(r, 'premierEtDernier') && r.porteur === null)) enterRepartition(s, r);
        sync(s, ctx);
      },
    },
    prendre: {
      schema: z.object({ contract: z.number().int(), pourFantome: pf }),
      apply(s, a, ctx) {
        const r = guard(s, ctx, 'prendre', a);
        const t = r.turn!;
        r.contracts[a.contract]!.owner = t;
        r.turn = nextTaker(r, t, false);
        afterDraft(s, r);
        sync(s, ctx);
      },
    },
    proposer: {
      schema: z.object({ contract: z.number().int() }),
      apply(s, a, ctx) {
        const r = guard(s, ctx, 'proposer', a);
        r.offer = a.contract;
        r.answers = Object.fromEntries(respondents(r).map((p) => [p, null]));
        sync(s, ctx);
      },
    },
    repondre: {
      schema: z.object({ oui: z.boolean() }),
      apply(s, a, ctx) {
        guard(s, ctx, 'repondre', a).answers[ctx.player] = a.oui;
        sync(s, ctx);
      },
    },
    attribuer: {
      schema: z.object({ contract: z.number().int(), seat: z.string() }),
      apply(s, a, ctx) {
        const r = guard(s, ctx, 'attribuer', a);
        r.contracts[a.contract]!.owner = a.seat;
        r.offer = null;
        r.answers = {};
        afterDraft(s, r);
        sync(s, ctx);
      },
    },
    jouer: {
      schema: z.object({ card, pourFantome: pf }),
      apply(s, a, ctx) {
        const r = guard(s, ctx, 'jouer', a);
        const tr = r.trick!;
        const seat = toPlay(r)!;
        if (seat === 'fantome') playFromPiles(r.piles, a.card);
        else r.hands[seat] = r.hands[seat]!.filter((c) => !sameCard(c, a.card));
        tr.plays.push({ seat, card: a.card });
        if (tr.plays.length === r.seats.length) {
          const best = tr.plays[trickWinner(tr.plays)]!;
          tr.winner = best.seat;
          r.tricks.push(tr);
          const out = settleTrick(r, missionOf(r), name);
          const i = r.tricks.length - 1;
          // Seul le dernier pli se revoit : le journal ne nomme que le gagnant et ses livraisons, jamais les cartes jouées.
          const del = r.contracts.filter((c) => c.doneAt === i).map((c) => cardName(c.card));
          r.log.push(`Pli ${i + 1} · ${name(best.seat)} remporte le pli${del.length ? ` et livre ${del.join(', ')}` : ''}.`);
          if (out.status === 'continue') r.trick = { leader: best.seat, plays: [], winner: null };
          else {
            r.trick = null;
            r.outcome = out;
            s.phase = 'fin';
            r.log.push(out.status === 'win' ? 'Étape réussie.' : `Échec : ${out.reason}`);
          }
        }
        sync(s, ctx);
      },
    },
    lanterne: {
      schema: z.object({ card, pos: z.enum(['haut', 'milieu', 'bas']).nullable() }),
      apply(s, a, ctx) {
        const r = guard(s, ctx, 'lanterne', a);
        r.lanterns[ctx.player] = { card: a.card, pos: a.pos };
        const dit = { haut: 'sa plus forte', milieu: 'sa seule', bas: 'sa plus faible' };
        r.log.push(a.pos ? `${name(ctx.player)} lève sa lanterne : ${cardName(a.card)}, ${dit[a.pos]}.` : `${name(ctx.player)} lève sa lanterne voilée : ${cardName(a.card)}.`);
        sync(s, ctx);
      },
    },
    feu: {
      schema: z.object({ dir: z.enum(['gauche', 'droite']) }),
      apply(s, a, ctx) {
        const r = guard(s, ctx, 'feu', a);
        r.distress = { dir: a.dir, accepted: [ctx.player], given: {}, done: false };
        r.log.push(`${name(ctx.player)} propose un feu de détresse vers la ${a.dir}.`);
        sync(s, ctx);
      },
    },
    accepter: {
      schema: z.object({}),
      apply(s, a, ctx) {
        guard(s, ctx, 'accepter', a).distress!.accepted.push(ctx.player);
        sync(s, ctx);
      },
    },
    refuser: {
      schema: z.object({}),
      apply(s, a, ctx) {
        const r = guard(s, ctx, 'refuser', a);
        r.distress = null;
        r.log.push(`${name(ctx.player)} refuse le feu de détresse.`);
        sync(s, ctx);
      },
    },
    ceder: {
      schema: z.object({ card }),
      apply(s, a, ctx) {
        const r = guard(s, ctx, 'ceder', a);
        const d = r.distress!;
        d.given[ctx.player] = a.card;
        const hs = humans(r);
        if (hs.every((p) => d.given[p])) {
          const to = passTargets(hs, d.dir);
          for (const p of hs) r.hands[p] = r.hands[p]!.filter((c) => !sameCard(c, d.given[p]!));
          for (const p of hs) r.hands[to[p]!]!.push(d.given[p]!);
          d.given = {};
          d.done = true;
          s.attempts[String(r.mission)]!++;
          r.log.push('Feu de détresse : chacun a reçu la carte de son voisin.');
        }
        sync(s, ctx);
      },
    },
    continuer: {
      schema: z.object({}),
      apply(s, a, ctx) {
        const r = guard(s, ctx, 'continuer', a);
        if (r.outcome?.status === 'win' && !s.won.includes(r.mission)) s.won.push(r.mission);
        s.round = null;
        s.phase = 'route';
        sync(s, ctx);
      },
    },
    terminer: {
      schema: z.object({}),
      apply(s, a, ctx) {
        guard(s, ctx, 'terminer', a);
        s.ended = true;
      },
    },
  },
  playerView: roundView,
  endIf: (s) =>
    s.ended
      ? { winners: s.won.length === MISSIONS.length ? s.players : [], scores: Object.fromEntries(s.players.map((p) => [p, s.won.length])) }
      : undefined,
  // Exhaustif : chaque candidat passe par `check`, la même fonction que `apply`.
  legalActions: (s, p) => legal(s, p),
});
