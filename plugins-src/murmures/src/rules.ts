import { assignTeams, defineGame, z, type ActionContext, type ActionIntent, type PlayerId } from '@webgames/sdk';
import { normalize, WORDS } from './words.js';

export type Team = 'a' | 'b';
export type Kind = 'a' | 'b' | 'neutre' | 'piege';

// Hidden information: playerView must never leak `key` to guessers before the game ends.
export interface State {
  words: string[];
  key: Kind[];
  revealed: boolean[];
  teams: Record<Team, PlayerId[]>;
  captains: Record<Team, PlayerId>;
  turn: Team;
  phase: 'indice' | 'devine';
  clue: { word: string; count: number } | null;
  guessesLeft: number;
  guessesThisTurn: number;
  winner: Team | null;
  log: string[];
}

export interface View {
  words: string[];
  revealed: (Kind | null)[];
  key: Kind[] | null;
  teams: Record<Team, PlayerId[]>;
  captains: Record<Team, PlayerId>;
  turn: Team;
  phase: 'indice' | 'devine';
  clue: { word: string; count: number } | null;
  guessesLeft: number;
  myTeam: Team;
  remaining: Record<Team, number>;
  /** sent as-is: only revealed information goes in it */
  log: string[];
}

const NAMES: Record<Team, string> = { a: 'Ambre', b: 'Azur' };
const KIND_LABEL: Record<Kind, string> = { a: 'Ambre', b: 'Azur', neutre: 'neutre', piege: 'piège' };
const other = (t: Team): Team => (t === 'a' ? 'b' : 'a');
const teamOf = (s: State, p: PlayerId): Team => (s.teams.a.includes(p) ? 'a' : 'b');
// at least 4 players and 2 balanced teams: each team has at least one guesser besides its captain
const guessers = (s: State, t: Team): PlayerId[] => s.teams[t].filter((p) => p !== s.captains[t]);
const remaining = (s: State, t: Team): number => s.key.filter((k, i) => k === t && !s.revealed[i]).length;

function log(s: State, line: string): void {
  s.log.push(line);
  if (s.log.length > 50) s.log.splice(0, s.log.length - 50);
}

function endTurn(s: State, ctx: ActionContext): void {
  log(s, 'Fin du tour');
  s.turn = other(s.turn);
  s.phase = 'indice';
  s.clue = null;
  s.guessesLeft = 0;
  s.guessesThisTurn = 0;
  ctx.setActive([s.captains[s.turn]]);
}

function mustGuess(s: State, ctx: ActionContext): void {
  if (s.phase !== 'devine') ctx.invalid("Attends l'indice de ton capitaine");
}

export default defineGame({
  setup(ctx): State {
    const [a, b] = assignTeams(ctx.players, 2, ctx.random) as [PlayerId[], PlayerId[]];
    const key = ctx.random.shuffle<Kind>([
      ...Array<Kind>(9).fill('a'),
      ...Array<Kind>(8).fill('b'),
      ...Array<Kind>(7).fill('neutre'),
      'piege',
    ]);
    ctx.setActive([a[0]!]);
    return {
      words: ctx.random.shuffle(WORDS).slice(0, 25),
      key,
      revealed: Array<boolean>(25).fill(false),
      teams: { a, b },
      captains: { a: a[0]!, b: b[0]! },
      turn: 'a',
      phase: 'indice',
      clue: null,
      guessesLeft: 0,
      guessesThisTurn: 0,
      winner: null,
      log: [],
    };
  },
  actions: {
    clue: {
      schema: z.object({ word: z.string(), count: z.number().int() }),
      apply(s, { word, count }, ctx) {
        if (ctx.player !== s.captains[s.turn]) ctx.invalid("Seul ton capitaine donne l'indice");
        const w = word.trim();
        if (!/^\p{L}[\p{L}-]{0,29}$/u.test(w)) ctx.invalid('Un seul mot, sans espace');
        const n = normalize(w);
        if (s.words.some((g, i) => !s.revealed[i] && normalize(g) === n)) ctx.invalid('Ce mot est sur la grille');
        if (count < 1 || count > 9) ctx.invalid('Le chiffre va de 1 à 9');
        s.clue = { word: w, count };
        s.guessesLeft = count + 1;
        s.guessesThisTurn = 0;
        s.phase = 'devine';
        log(s, `Indice de l'équipe ${NAMES[s.turn]} : ${w} ${count}`);
        ctx.setActive(guessers(s, s.turn));
      },
    },
    guess: {
      schema: z.object({ index: z.number().int().min(0).max(24) }),
      apply(s, { index }, ctx) {
        mustGuess(s, ctx);
        if (s.revealed[index]) ctx.invalid('Cette case est déjà révélée');
        const k = s.key[index]!;
        s.revealed[index] = true;
        s.guessesThisTurn++;
        log(s, `${s.words[index]} : ${KIND_LABEL[k]}`);
        if (k === 'piege') {
          s.winner = other(s.turn);
          return;
        }
        if (k !== s.turn) {
          if (k !== 'neutre' && remaining(s, k) === 0) {
            s.winner = k;
            return;
          }
          return endTurn(s, ctx);
        }
        if (remaining(s, k) === 0) {
          s.winner = k;
          return;
        }
        s.guessesLeft--;
        if (s.guessesLeft === 0) endTurn(s, ctx);
      },
    },
    stop: {
      schema: z.object({}),
      apply(s, _p, ctx) {
        mustGuess(s, ctx);
        if (s.guessesThisTurn === 0) ctx.invalid("Fais au moins une proposition avant de t'arrêter");
        endTurn(s, ctx);
      },
    },
  },
  playerView(s, player): View {
    const myTeam = teamOf(s, player);
    const isCaptain = s.captains[myTeam] === player;
    return {
      words: s.words,
      revealed: s.key.map((k, i) => (s.revealed[i] ? k : null)),
      // the full key is shown to everyone once the game is over
      key: isCaptain || s.winner !== null ? s.key : null,
      teams: s.teams,
      captains: s.captains,
      turn: s.turn,
      phase: s.phase,
      clue: s.clue,
      guessesLeft: s.guessesLeft,
      myTeam,
      remaining: { a: remaining(s, 'a'), b: remaining(s, 'b') },
      log: s.log,
    };
  },
  endIf(s) {
    return s.winner === null ? undefined : { winners: s.teams[s.winner] };
  },
  // Exact: the state knows each player's team and role.
  legalActions(s, player): ActionIntent[] {
    if (s.winner !== null || teamOf(s, player) !== s.turn) return [];
    const captain = s.captains[s.turn] === player;
    if (s.phase === 'indice') {
      return captain ? [1, 2, 3].map((count) => ({ name: 'clue', payload: { word: 'indice', count } })) : [];
    }
    if (captain) return [];
    const guesses: ActionIntent[] = s.revealed.flatMap((r, index) => (r ? [] : [{ name: 'guess', payload: { index } }]));
    return s.guessesThisTurn > 0 ? [...guesses, { name: 'stop', payload: {} }] : guesses;
  },
});
