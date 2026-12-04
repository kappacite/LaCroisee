// Analyse de la campagne : plafond (solveur omniscient) contre bot équitable, export JSONL.
// Usage : node plugins-src/cordee/scripts/analyse.ts [--players 2,3,4] [--games 500] [--bot-games 20] [--samples 8]
//         [--scenario 3-2] [--seed cordee] [--out manches.jsonl] [--workers N]   (prérequis : corepack pnpm build)
import { availableParallelism } from 'node:os';
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isMainThread, parentPort, workerData, Worker } from 'node:worker_threads';
import { createRandom, seedToRngState } from '@webgames/sdk';
import type { PlayerId } from '@webgames/sdk';
import { hasMod, newRound, place } from '../src/core.ts';
import type { Card, Round, Scenario } from '../src/core.ts';
import { fairMove } from '../src/bot.ts';
import { roundView } from '../src/rules.ts';
import type { State } from '../src/rules.ts';
import { SCENARIOS } from '../src/scenarios.ts';
import { solve } from '../src/solver.ts';

interface Opts { games: number; botGames: number; samples: number; seed: string; withLines: boolean }
interface Job { id: string; n: number }
interface Move { rank: number; player: PlayerId; card: Card; palier: number; faceUp: boolean }
interface Result {
  id: string; n: number; plafond: number; plafondBot: number; bot: number; botGames: number; games: number; lines: string[];
}

const rng = (seed: string) => createRandom(seedToRngState(seed)).random;
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

const rocherOf = (r: Round): { card: Card; palier: number } | null => {
  const palier = r.board.findIndex((pal) => pal.some((x) => x.player === null));
  const x = r.board[palier]?.find((y) => y.player === null);
  return x ? { card: copy(x.card), palier } : null;
};

function runJob(job: Job, o: Opts): Result {
  const sc = SCENARIOS.find((s) => s.id === job.id) as Scenario;
  const players: PlayerId[] = Array.from({ length: job.n }, (_, p) => String(p));
  const budget = hasMod(sc, 'silence') ? 0 : 4;
  const res: Result = { id: job.id, n: job.n, plafond: 0, plafondBot: 0, bot: 0, botGames: o.botGames, games: o.games, lines: [] };
  const line = (seed: string, bot: string, hands: Record<PlayerId, Card[]>, moves: Move[], win: boolean, failures: unknown[], rocher: unknown = null): void => {
    if (o.withLines) res.lines.push(JSON.stringify({ scenario: job.id, players: job.n, seed, bot, hands, moves, win, failures, rocher }));
  };
  for (let i = 0; i < Math.max(o.games, o.botGames); i++) {
    const seed = `${o.seed}:${job.id}:${job.n}:${i}`;
    if (i < o.games || i < o.botGames) {
      const r = newRound(sc, players, budget, rng(seed));
      const hands = copy(r.hands);
      const sol = solve(r, sc);
      if (i < o.games && sol) res.plafond++;
      if (i < o.botGames && sol) res.plafondBot++;
      if (i < o.games) {
        const moves = (sol ?? []).map((m, k) => ({ rank: k + 1, player: m.player, card: m.card, palier: m.palier, faceUp: false }));
        line(seed, 'plafond', hands, moves, sol !== null, [], rocherOf(r));
      }
    }
    if (i < o.botGames) {
      const r = newRound(sc, players, budget, rng(seed));
      const hands = copy(r.hands);
      const random = rng(`${seed}:bot`);
      const moves: Move[] = [];
      while (r.placed < 12) {
        const st = { phase: 'pose', round: r, players, won: [], last: null, lastWin: false, budget, ended: false } as State;
        // Premier coup libre : chacun calcule son meilleur coup, le meilleur score joue (égalité : plus petit siège).
        const who = r.turn === null ? players : [r.turn];
        let pick: { p: PlayerId; m: ReturnType<typeof fairMove> } | null = null;
        for (const p of who) {
          const m = fairMove(roundView(st, p), sc, players, p, random, o.samples);
          if (!pick || m.score > pick.m.score) pick = { p, m };
        }
        const { p, m } = pick as NonNullable<typeof pick>;
        moves.push({ rank: r.placed + 1, player: p, card: copy((r.hands[p] as Card[])[m.card] as Card), palier: m.palier, faceUp: false });
        place(r, sc, p, m.card, m.palier, false);
      }
      const ev = (r as Round).evaluation as NonNullable<Round['evaluation']>;
      if (ev.win) res.bot++;
      line(seed, 'equitable', hands, moves, ev.win, ev.failures, rocherOf(r));
    }
  }
  return res;
}

if (!isMainThread) {
  const o = workerData as Opts;
  parentPort?.on('message', (job: Job) => parentPort?.postMessage(runJob(job, o)));
} else {
  const { values: v } = parseArgs({
    options: {
      players: { type: 'string', default: '2,3,4' }, games: { type: 'string', default: '500' },
      'bot-games': { type: 'string', default: '20' }, samples: { type: 'string', default: '8' },
      scenario: { type: 'string' }, seed: { type: 'string', default: 'cordee' }, out: { type: 'string' },
      workers: { type: 'string', default: String(Math.max(1, availableParallelism() - 1)) },
    },
  });
  const o: Opts = { games: Number(v.games), botGames: Number(v['bot-games']), samples: Number(v.samples), seed: v.seed as string, withLines: v.out !== undefined };
  const counts = (v.players as string).split(',').map(Number);
  const jobs: Job[] = SCENARIOS.filter((s) => v.scenario === undefined || s.id === v.scenario).flatMap((s) => counts.map((n) => ({ id: s.id, n })));
  const results: Result[] = [];
  let next = 0;
  const pct = (a: number, b: number): number => (b === 0 ? NaN : (100 * a) / b);
  const fmt = (x: number): string => (Number.isNaN(x) ? '-' : x.toFixed(1));
  const finish = (): void => {
    const order = (r: Result): number => jobs.findIndex((j) => j.id === r.id && j.n === r.n);
    results.sort((a, b) => order(a) - order(b));
    const rows = ['| scénario | joueurs | plafond % | bot % | écart |', '| --- | --- | --- | --- | --- |'];
    for (const r of results) {
      const bot = pct(r.bot, r.botGames);
      rows.push(`| ${r.id} | ${r.n} | ${fmt(pct(r.plafond, r.games))} | ${fmt(bot)} | ${fmt(pct(r.plafondBot, r.botGames) - bot)} |`);
    }
    console.log(rows.join('\n'));
    console.log('\nécart = plafond % sur les mêmes donnes que le bot − bot %');
    if (v.out) writeFileSync(v.out, results.flatMap((r) => r.lines).map((l) => `${l}\n`).join(''));
  };
  const size = Math.min(Number(v.workers), jobs.length);
  if (size === 0) finish();
  let live = size;
  for (let w = 0; w < size; w++) {
    const worker = new Worker(new URL(import.meta.url), { workerData: o });
    const feed = (): void => { if (next < jobs.length) worker.postMessage(jobs[next++]); else void worker.terminate(); };
    worker.on('message', (r: Result) => {
      results.push(r);
      process.stderr.write(`\r${results.length}/${jobs.length}`);
      feed();
    });
    worker.on('error', (e) => { console.error(e); process.exit(1); });
    worker.on('exit', () => { if (--live === 0) { process.stderr.write('\n'); if (results.length !== jobs.length) { console.error('worker terminé sans résultat'); process.exit(1); } finish(); } });
    feed();
  }
}
