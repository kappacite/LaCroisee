import { defineGame, z, type ActionContext, type ActionIntent, type PlayerId } from '@webgames/sdk';
import { checkPlacement, fogged, hasMod, newRound, place, type Card, type Constraint, type Evaluation, type Round, type Scenario } from './core.ts';
import { SCENARIOS, scenarioById } from './scenarios.ts';

export interface State {
  phase: 'choix' | 'bivouac' | 'pose' | 'revelation';
  won: string[]; last: string | null; lastWin: boolean; budget: number;
  round: Round | null; ended: boolean;
  players: PlayerId[];
}
export interface PublicPlaced { player: PlayerId | null; rank: number; card: Card | null; faceUp: boolean } // card null = face cachée non révélée
export interface View {
  phase: State['phase']; won: string[]; unlocked: string[]; budget: number;
  last: string | null; lastWin: boolean; // dernier scénario joué et son issue (budget = celui d'un nouvel essai)
  scenario: string | null;
  constraints: (Constraint[] | null)[]; // null = brouillard actif
  board: PublicPlaced[][];
  hand: Card[]; handCounts: Record<PlayerId, number>;
  turn: PlayerId | null; hintsLeft: number; placed: number;
  shown: Record<PlayerId, Card | null>;
  revealed: number; evaluation: Evaluation | null; // non null seulement révélation complète
}

const unlockedIds = (won: string[]): string[] =>
  SCENARIOS.filter((sc, i) => i === 0 || won.includes(sc.id) || won.includes((SCENARIOS[i - 1] as Scenario).id)).map((sc) => sc.id);

/** Étapes de révélation = cartes encore cachées à au moins un joueur (face cachée). */
const total = (r: Round): number => r.board.reduce((n, p) => n + p.filter((x) => !x.faceUp).length, 0);
const scenarioOf = (r: Round): Scenario => scenarioById(r.scenario) as Scenario;
const hintsLeft = (r: Round): number => r.budget - r.hintsUsed;

/** Qui peut jouer maintenant. */
function activeFor(s: State, players: readonly PlayerId[]): PlayerId[] {
  const r = s.round;
  if (!r) return [...players];
  if (s.phase === 'bivouac') return players.filter((p) => r.shown[p] === null);
  if (s.phase === 'pose' && r.turn !== null) return [r.turn];
  return [...players];
}

const sync = (s: State, ctx: ActionContext): void => ctx.setActive(activeFor(s, ctx.players));

export function roundView(s: State, player: PlayerId): View {
  const r = s.round;
  const base = { phase: s.phase, won: s.won, unlocked: unlockedIds(s.won), budget: s.budget, last: s.last, lastWin: s.lastWin };
  if (!r) {
    return { ...base, scenario: null, constraints: [], board: [], hand: [], handCounts: {}, turn: null, hintsLeft: 0, placed: 0, shown: {}, revealed: 0, evaluation: null };
  }
  const sc = scenarioOf(r);
  let idx = 0;
  const board: PublicPlaced[][] = r.board.map((pal) =>
    pal.map((x) => {
      const open = x.faceUp || x.player === null || idx < r.revealed; // face cachée : personne ne la voit, pas même son poseur (il doit s'en souvenir)
      if (!x.faceUp) idx++; // les cartes déjà publiques ne comptent pas comme étape
      return { player: x.player, rank: x.rank, card: open ? x.card : null, faceUp: x.faceUp };
    }),
  );
  const handCounts: Record<PlayerId, number> = {};
  for (const p of r.players) handCounts[p] = (r.hands[p] as Card[]).length;
  return {
    ...base,
    scenario: r.scenario,
    constraints: r.board.map((_, i) => (fogged(r, sc, i) ? null : (sc.constraints[i] ?? []))),
    board,
    hand: Object.hasOwn(r.hands, player) ? (r.hands[player] as Card[]) : [],
    handCounts,
    turn: r.turn,
    hintsLeft: hintsLeft(r),
    placed: r.placed,
    shown: r.shown,
    revealed: r.revealed,
    evaluation: s.phase === 'revelation' && r.revealed >= total(r) ? r.evaluation : null,
  };
}

function need(s: State, phase: State['phase'], ctx: ActionContext): Round {
  if (s.phase !== phase || !s.round) ctx.invalid("Ce n'est pas le moment.");
  return s.round as Round;
}

export default defineGame({
  setup(ctx): State {
    ctx.setActive(ctx.players);
    return { phase: 'choix', won: [], last: null, lastWin: false, budget: 4, round: null, ended: false, players: [...ctx.players] };
  },
  actions: {
    choisir: {
      schema: z.object({ scenario: z.string() }),
      apply(s, { scenario }, ctx) {
        if (s.phase !== 'choix') ctx.invalid("Ce n'est pas le moment.");
        const sc = scenarioById(scenario);
        if (!sc || !unlockedIds(s.won).includes(scenario)) ctx.invalid("Ce scénario n'est pas débloqué.");
        const target = sc as Scenario;
        if (scenario !== s.last || s.lastWin) s.budget = 4;
        s.round = newRound(target, [...ctx.players], hasMod(target, 'silence') ? 0 : s.budget, ctx.random);
        s.phase = hasMod(target, 'bivouac') ? 'bivouac' : 'pose';
        sync(s, ctx);
      },
    },
    terminer: {
      schema: z.object({}),
      apply(s, _p, ctx) {
        if (s.phase !== 'choix') ctx.invalid("Ce n'est pas le moment.");
        s.ended = true;
      },
    },
    montrer: {
      schema: z.object({ card: z.number().int() }),
      apply(s, { card }, ctx) {
        const r = need(s, 'bivouac', ctx);
        if (r.shown[ctx.player] !== null) ctx.invalid('Vous avez déjà montré une carte.');
        const c = (r.hands[ctx.player] as Card[])[card];
        if (!c) ctx.invalid('Carte inconnue.');
        r.shown[ctx.player] = { ...(c as Card) };
        if (r.players.every((p) => r.shown[p] !== null)) s.phase = 'pose';
        sync(s, ctx);
      },
    },
    poser: {
      schema: z.object({ card: z.number().int(), palier: z.number().int(), faceUp: z.boolean() }),
      apply(s, { card, palier, faceUp }, ctx) {
        const r = need(s, 'pose', ctx);
        const reason = checkPlacement(r, scenarioOf(r), ctx.player, card, palier, faceUp);
        if (reason) ctx.invalid(reason);
        place(r, scenarioOf(r), ctx.player, card, palier, faceUp);
        if (r.placed >= 12) s.phase = 'revelation';
        sync(s, ctx);
      },
    },
    suivant: {
      schema: z.object({}),
      apply(s, _p, ctx) {
        const r = need(s, 'revelation', ctx);
        if (r.revealed >= total(r)) ctx.invalid('Tout est déjà révélé.');
        r.revealed++;
      },
    },
    continuer: {
      schema: z.object({}),
      apply(s, _p, ctx) {
        const r = need(s, 'revelation', ctx);
        if (r.revealed < total(r)) ctx.invalid('La révélation n’est pas terminée.');
        const win = (r.evaluation as Evaluation).win;
        if (win) {
          if (!s.won.includes(r.scenario)) s.won.push(r.scenario);
        } else if (!hasMod(scenarioOf(r), 'silence')) s.budget = Math.min(7, s.budget + 1);
        s.last = r.scenario;
        s.lastWin = win;
        s.round = null;
        s.phase = 'choix';
        sync(s, ctx);
      },
    },
  },
  playerView: roundView,
  endIf: (s) =>
    s.ended
      ? { winners: s.won.length === SCENARIOS.length ? s.players : [], scores: Object.fromEntries(s.players.map((p) => [p, s.won.length])) }
      : undefined,
  legalActions(s, player): ActionIntent[] {
    if (s.ended) return [];
    const r = s.round;
    if (s.phase === 'choix') {
      return [...unlockedIds(s.won).map((scenario) => ({ name: 'choisir', payload: { scenario } })), { name: 'terminer', payload: {} }];
    }
    if (!r) return [];
    const hand = (r.hands[player] ?? []) as Card[];
    if (s.phase === 'bivouac') {
      return r.shown[player] === null ? hand.map((_, card) => ({ name: 'montrer', payload: { card } })) : [];
    }
    if (s.phase === 'pose') {
      const sc = scenarioOf(r);
      const out: ActionIntent[] = [];
      for (let card = 0; card < hand.length; card++) {
        for (let palier = 0; palier < r.board.length; palier++) {
          for (const faceUp of hintsLeft(r) > 0 ? [false, true] : [false]) {
            if (checkPlacement(r, sc, player, card, palier, faceUp) === null) out.push({ name: 'poser', payload: { card, palier, faceUp } });
          }
        }
      }
      return out;
    }
    return [{ name: r.revealed < total(r) ? 'suivant' : 'continuer', payload: {} }];
  },
});
