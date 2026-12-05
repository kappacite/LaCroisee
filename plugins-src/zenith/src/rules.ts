import { defineGame, z, type ActionContext, type ActionIntent, type PlayerId, type Random } from '@webgames/sdk';
import { CARDS, count, deck, drawOne, neighbour, roll, type Face, type Kind, type Pile } from './core.ts';

export type Step = 'lancer' | 'donner' | 'jouer';
export type Pending =
  | { k: 'bourrasque'; victim: PlayerId } // la victime choisit la carte gardée
  | { k: 'tempete'; waiting: PlayerId[] } // chacun garde 2 cartes
  | { k: 'aveugle'; drawer: PlayerId; left: number; then: 'donner' | 'fin' }; // pioche à l'aveugle (pioche et défausse vides)
export interface State {
  seats: PlayerId[]; dice: Record<string, number>; hands: Record<string, Kind[]>; calme: Record<string, number>;
  pile: Pile; dir: 1 | -1; turn: PlayerId; step: Step; faces: Face[]; toGive: number; // Cordes restant à donner
  pending: Pending | null; winner: PlayerId | null; log: string[]; startRolls: string[];
}
export interface View {
  seats: PlayerId[]; me: PlayerId; hand: Kind[];
  dice: Record<string, number>; cards: Record<string, number>; calme: Record<string, number>;
  drawCount: number; discardCount: number; lastDiscard: Kind | null; dir: 1 | -1;
  turn: PlayerId; step: Step; faces: Face[]; toGive: number; suns: number; corde2: boolean; // corde2 = ≥2 Cordes (Larguer interdit)
  pending: { k: Pending['k']; who: PlayerId[] } | null; winner: PlayerId | null; log: string[];
}

type Dir = 'gauche' | 'droite';
type Payload = { to?: string; card?: Kind; target?: string; dir?: Dir; cards?: Kind[]; from?: string; index?: number };

const NOW = 'Ce n’est pas le moment.';
const TURN = 'Ce n’est pas ton tour.';
const KINDS = Object.keys(CARDS) as [Kind, ...Kind[]];
const FACE_NAMES: Record<Face, string> = { soleil: 'Soleil', courrier: 'Courrier', corde: 'Corde', nuage: 'Nuage' };
const NEEDS_TARGET: Kind[] = ['calme', 'troc', 'abordage', 'bourrasque'];

const name = (p: PlayerId): string => `@{${p}}`;
const plural = (n: number, w: string): string => `${n} ${w}${n > 1 ? 's' : ''}`;
const summary = (faces: Face[]): string =>
  (Object.keys(FACE_NAMES) as Face[]).filter((f) => count(faces, f) > 0).map((f) => plural(count(faces, f), FACE_NAMES[f])).join(', ');
const after = (s: State, from: PlayerId, dir: number = s.dir): PlayerId => s.seats[(s.seats.indexOf(from) + dir + s.seats.length) % s.seats.length]!;
const holders = (s: State, p: PlayerId): PlayerId[] => s.seats.filter((x) => x !== p && s.hands[x]!.length > 0);

/** Les joueurs qui peuvent agir maintenant (seule source pour les joueurs actifs). */
function whoActs(s: State): PlayerId[] {
  const pd = s.pending;
  if (s.winner) return [];
  if (!pd) return [s.turn];
  return pd.k === 'bourrasque' ? [pd.victim] : pd.k === 'tempete' ? pd.waiting : [pd.drawer];
}

/** Garde exacte d'un multiensemble de cartes dans une main. */
const inHand = (hand: Kind[], cards: Kind[]): boolean => {
  const h = [...hand];
  return cards.every((c) => { const i = h.indexOf(c); if (i < 0) return false; h.splice(i, 1); return true; });
};

const stepError = (s: State): string | null =>
  s.step === 'lancer' ? 'Lance d’abord tes dés.' : s.step === 'donner' ? 'Donne d’abord tes Cordes.' : null;

/** Raison du refus, ou null si `p` peut jouer `action` maintenant. Seule source de vérité pour apply et legalActions. */
function check(s: State, p: PlayerId, action: string, a: Payload): string | null {
  if (s.winner) return 'La partie est terminée.';
  const pd = s.pending;
  if (action === 'garder') {
    if (!pd || pd.k === 'aveugle' || !whoActs(s).includes(p)) return NOW;
    const need = pd.k === 'bourrasque' ? 1 : 2;
    const cards = a.cards!;
    if (cards.length !== need) return `Garde exactement ${plural(need, 'carte')}.`;
    return inHand(s.hands[p]!, cards) ? null : 'Tu n’as pas ces cartes.';
  }
  if (action === 'aveugle') {
    if (pd?.k !== 'aveugle' || pd.drawer !== p) return NOW;
    if (a.from === undefined || a.from === p || !s.seats.includes(a.from)) return 'Choisis un adversaire.';
    return a.index! >= 0 && a.index! < s.hands[a.from]!.length ? null : 'Cette position n’existe pas.';
  }
  if (p !== s.turn) return TURN;
  if (pd) return 'Attends le choix des autres joueurs.';
  switch (action) {
    case 'lancer': return s.step === 'lancer' ? null : NOW;
    case 'donner':
      if (s.step !== 'donner') return s.step === 'lancer' ? stepError(s) : NOW;
      if (a.to === undefined || !s.seats.includes(a.to)) return 'Choisis un joueur.';
      return a.to === p ? 'Tu ne peux pas te donner un dé.' : null;
    case 'terminer': return stepError(s);
    case 'jouer': {
      const e = stepError(s);
      if (e) return e;
      const c = a.card!;
      if (!s.hands[p]!.includes(c)) return 'Tu n’as pas cette carte.';
      const { cost, name: cn } = CARDS[c];
      if (cost > count(s.faces, 'soleil')) return `Il te faut ${plural(cost, 'Soleil')} pour jouer ${cn}.`;
      const t = a.target;
      const wantsTarget = NEEDS_TARGET.includes(c) || (c === 'grappin' && holders(s, p).length > 0);
      const wantsDir = c === 'alize' || c === 'tourbillon';
      if (!wantsTarget && t !== undefined) return `${cn} n’a pas de cible.`;
      if (!wantsDir && a.dir !== undefined) return `${cn} n’a pas de sens.`;
      if (wantsTarget && (t === undefined || t === p || !s.seats.includes(t))) return 'Choisis un adversaire.';
      if (wantsDir && !a.dir) return 'Choisis un sens.';
      if (c === 'bourrasque' && s.hands[t!]!.length < 2) return `${name(t!)} n’a pas 2 cartes.`;
      if (c === 'grappin' && wantsTarget && s.hands[t!]!.length === 0) return `${name(t!)} n’a pas de carte.`;
      if (c === 'larguer' && count(s.faces, 'corde') >= 2) return 'Larguer un sac est interdit après 2 Cordes.';
      return null;
    }
  }
  return NOW;
}

function legal(s: State, p: PlayerId): ActionIntent[] {
  const c: ActionIntent[] = [];
  const add = (name: string, payload: Payload): void => { c.push({ name, payload }); };
  const hand = s.hands[p]!;
  add('lancer', {}); add('terminer', {});
  for (const to of s.seats) add('donner', { to });
  for (const card of new Set(hand)) {
    add('jouer', { card });
    for (const target of s.seats) add('jouer', { card, target });
    add('jouer', { card, dir: 'gauche' }); add('jouer', { card, dir: 'droite' });
  }
  const kinds = [...new Set(hand)];
  kinds.forEach((k, i) => {
    add('garder', { cards: [k] });
    for (const k2 of kinds.slice(i)) if (k2 !== k || hand.filter((x) => x === k).length > 1) add('garder', { cards: [k, k2] });
  });
  for (const from of s.seats) s.hands[from]!.forEach((_, index) => add('aveugle', { from, index }));
  return c.filter((x) => check(s, p, x.name, x.payload as Payload) === null);
}

/** Victoire dès qu'un joueur n'a plus de dé : le joueur actif d'abord, puis le sens de jeu. */
function win(s: State): boolean {
  const order = [s.turn];
  while (order.length < s.seats.length) order.push(after(s, order.at(-1)!));
  const w = order.find((p) => s.dice[p] === 0);
  if (w === undefined) return false;
  s.winner = w;
  s.pending = null;
  s.log.push(`${name(w)} atteint le zénith : plus aucun sac de lest !`);
  return true;
}

function endTurn(s: State): void {
  s.faces = [];
  s.toGive = 0;
  s.step = 'lancer';
  s.turn = after(s, s.turn);
  while ((s.calme[s.turn] ?? 0) > 0) {
    s.calme[s.turn]!--;
    s.pile.discard.push('calme'); // Calme plat se défausse quand le tour est sauté
    s.log.push(`${name(s.turn)} saute son tour.`);
    s.turn = after(s, s.turn);
  }
}

/** Pioche n cartes ; pioche et défausse vides → pioche à l'aveugle chez un adversaire ; personne n'a de carte → rien. */
function draw(s: State, p: PlayerId, n: number, then: 'donner' | 'fin', random: Random): void {
  for (let i = 0; i < n; i++) {
    if (s.pile.draw.length === 0 && s.pile.discard.length > 0) s.log.push('La défausse est remélangée pour former la pioche.');
    const c = drawOne(s.pile, random);
    if (c) { s.hands[p]!.push(c); continue; }
    if (holders(s, p).length > 0) {
      s.pending = { k: 'aveugle', drawer: p, left: n - i, then };
      return;
    }
    break;
  }
  if (then === 'fin') endTurn(s);
}

/** La carte jouée quitte la main, l'effet s'applique, puis elle est défaussée (sauf Calme plat, posé devant sa cible). */
function play(s: State, p: PlayerId, a: Payload, random: Random): void {
  const card = a.card!;
  s.hands[p]!.splice(s.hands[p]!.indexOf(card), 1);
  effect(s, p, a, random);
  if (card !== 'calme') s.pile.discard.push(card);
}

function effect(s: State, p: PlayerId, a: Payload, random: Random): void {
  const card = a.card!;
  const t = a.target!;
  const hand = s.hands[p]!;
  s.log.push(`${name(p)} joue ${CARDS[card].name}${a.target ? ` sur ${name(t)}` : ''}${a.dir ? ` (vers la ${a.dir})` : ''}.`);
  switch (card) {
    case 'calme': s.calme[t] = (s.calme[t] ?? 0) + 1; break;
    case 'vent':
      s.dir = s.dir === 1 ? -1 : 1;
      s.step = 'lancer'; s.faces = []; s.toGive = 0;
      s.log.push(`Le sens s’inverse : ${name(p)} rejoue.`);
      return;
    case 'courrier': draw(s, p, 3, 'fin', random); return;
    case 'bourrasque':
      s.pending = { k: 'bourrasque', victim: t };
      s.log.push(`${name(t)} doit choisir la carte qu’il garde.`);
      return;
    case 'larguer':
      s.dice[p]!--;
      if (win(s)) return;
      break;
    case 'grappin':
      if (holders(s, p).length === 0) { draw(s, p, 1, 'fin', random); return; }
      hand.push(...s.hands[t]!.splice(random.int(s.hands[t]!.length), 1));
      s.log.push(`${name(p)} prend une carte à ${name(t)}.`);
      break;
    case 'troc': [s.hands[p], s.hands[t]] = [s.hands[t]!, s.hands[p]!]; break;
    case 'tempete': {
      const waiting = s.seats.filter((x) => x !== p && s.hands[x]!.length > 2);
      if (waiting.length === 0) break;
      s.pending = { k: 'tempete', waiting };
      s.log.push('Chaque joueur à plus de 2 cartes doit en choisir 2 à garder.');
      return;
    }
    case 'alize': case 'tourbillon': {
      const to = (q: PlayerId): PlayerId => neighbour(s.seats, q, a.dir!);
      const from = card === 'alize' ? s.hands : s.dice;
      const moved: Record<string, unknown> = {};
      for (const q of s.seats) moved[to(q)] = from[q];
      for (const q of s.seats) (from as Record<string, unknown>)[q] = moved[q];
      if (win(s)) return;
      break;
    }
    case 'abordage': [s.dice[p], s.dice[t]] = [s.dice[t]!, s.dice[p]!]; if (win(s)) return; break;
    case 'grandLargage':
      s.dice[p] = Math.max(0, s.dice[p]! - 2);
      if (win(s)) return;
      break;
  }
  endTurn(s);
}

const kind = z.enum(KINDS);
const guard = (s: State, ctx: ActionContext, action: string, a: Payload): void => {
  const why = check(s, ctx.player, action, a);
  if (why) ctx.invalid(why);
};
const sync = (s: State, ctx: ActionContext): void => ctx.setActive(whoActs(s));

export default defineGame({
  setup(ctx): State {
    const seats = [...ctx.players];
    const pile: Pile = { draw: ctx.random.shuffle(deck()), discard: [] };
    const startRolls: string[] = [];
    let candidates = seats;
    while (candidates.length > 1) {
      const suns = candidates.map((p) => {
        const faces = roll(4, ctx.random);
        startRolls.push(`${name(p)} lance : ${summary(faces)}.`);
        return count(faces, 'soleil');
      });
      const best = Math.max(...suns);
      candidates = candidates.filter((_, i) => suns[i] === best);
      if (candidates.length > 1) startRolls.push('Égalité : les joueurs à égalité relancent.');
    }
    const turn = candidates[0] ?? seats[0]!;
    ctx.setActive([turn]);
    return {
      seats, dice: Object.fromEntries(seats.map((p) => [p, 4])),
      hands: Object.fromEntries(seats.map((p) => [p, pile.draw.splice(0, 3)])),
      calme: Object.fromEntries(seats.map((p) => [p, 0])),
      pile, dir: 1, turn, step: 'lancer', faces: [], toGive: 0, pending: null, winner: null,
      log: [...startRolls, `${name(turn)} commence.`], startRolls,
    };
  },
  actions: {
    lancer: {
      schema: z.object({}),
      apply(s, a, ctx) {
        guard(s, ctx, 'lancer', a);
        const p = ctx.player;
        s.faces = roll(s.dice[p]!, ctx.random);
        s.toGive = count(s.faces, 'corde');
        s.step = s.toGive > 0 ? 'donner' : 'jouer';
        const mail = count(s.faces, 'courrier');
        s.log.push(`${name(p)} lance : ${summary(s.faces)}${mail ? ` et pioche ${plural(mail, 'carte')}` : ''}.`);
        draw(s, p, mail, 'donner', ctx.random);
        sync(s, ctx);
      },
    },
    donner: {
      schema: z.object({ to: z.string() }),
      apply(s, a, ctx) {
        guard(s, ctx, 'donner', a);
        s.dice[ctx.player]!--;
        s.dice[a.to]!++;
        s.toGive--;
        s.log.push(`${name(ctx.player)} donne un sac à ${name(a.to)}.`);
        if (!win(s) && s.toGive === 0) s.step = 'jouer';
        sync(s, ctx);
      },
    },
    jouer: {
      schema: z.object({ card: kind, target: z.string().optional(), dir: z.enum(['gauche', 'droite']).optional() }),
      apply(s, a, ctx) {
        guard(s, ctx, 'jouer', a);
        play(s, ctx.player, a, ctx.random);
        sync(s, ctx);
      },
    },
    terminer: {
      schema: z.object({}),
      apply(s, a, ctx) {
        guard(s, ctx, 'terminer', a);
        s.log.push(`${name(ctx.player)} termine son tour.`);
        endTurn(s);
        sync(s, ctx);
      },
    },
    garder: {
      schema: z.object({ cards: z.array(kind) }),
      apply(s, a, ctx) {
        guard(s, ctx, 'garder', a);
        const p = ctx.player;
        const pd = s.pending!;
        const rest = [...s.hands[p]!];
        for (const c of a.cards) rest.splice(rest.indexOf(c), 1);
        s.pile.discard.push(...rest);
        s.hands[p] = [...a.cards];
        s.log.push(`${name(p)} garde ${plural(a.cards.length, 'carte')} et défausse le reste.`);
        if (pd.k === 'tempete') pd.waiting = pd.waiting.filter((x) => x !== p);
        if (pd.k === 'bourrasque' || (pd.k === 'tempete' && pd.waiting.length === 0)) {
          s.pending = null;
          endTurn(s);
        }
        sync(s, ctx);
      },
    },
    aveugle: {
      schema: z.object({ from: z.string(), index: z.number().int() }),
      apply(s, a, ctx) {
        guard(s, ctx, 'aveugle', a);
        const pd = s.pending as Extract<Pending, { k: 'aveugle' }>;
        s.hands[pd.drawer]!.push(...s.hands[a.from]!.splice(a.index, 1));
        s.log.push(`${name(pd.drawer)} prend une carte à l’aveugle à ${name(a.from)}.`);
        s.pending = null;
        draw(s, pd.drawer, pd.left - 1, pd.then, ctx.random);
        sync(s, ctx);
      },
    },
  },
  playerView(s, me): View {
    return {
      seats: s.seats, me, hand: s.hands[me] ?? [],
      dice: s.dice, cards: Object.fromEntries(s.seats.map((p) => [p, s.hands[p]!.length])), calme: s.calme,
      drawCount: s.pile.draw.length, discardCount: s.pile.discard.length, lastDiscard: s.pile.discard.at(-1) ?? null, dir: s.dir,
      turn: s.turn, step: s.step, faces: s.faces, toGive: s.toGive,
      suns: count(s.faces, 'soleil'), corde2: count(s.faces, 'corde') >= 2,
      pending: s.pending ? { k: s.pending.k, who: whoActs(s) } : null,
      winner: s.winner, log: s.log.slice(-80),
    };
  },
  endIf: (s) => (s.winner ? { winners: [s.winner] } : undefined),
  // Exhaustif : chaque candidat passe par `check`, la même fonction que `apply`.
  legalActions: (s, p) => (whoActs(s).includes(p) ? legal(s, p) : []),
});
