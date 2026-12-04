import type { PlayerId } from '@webgames/sdk';
import { evaluate, hasMod, nextTurn } from './core.ts';
import type { Card, Placed, Round, Scenario } from './core.ts';

export interface Move { player: PlayerId; card: Card; palier: number }

const NONE = 1e9;

/**
 * Solveur omniscient : les poses restantes (dans l'ordre de jeu) qui gagnent, ou null.
 * Le premier joueur fixe le poseur de chaque rang ; on affecte alors les cartes restantes palier par palier
 * (sous-ensembles en masque, mémo des échecs), puis on ordonne les cartes de chacun pour honorer les `order`.
 * Toute séquence menant à un plateau gagnant est acceptée par checkPlacement (cf. task-5-report).
 */
export function solve(r: Round, sc: Scenario): Move[] | null {
  if (r.placed >= 12) return evaluate(r.board, sc, r.players).win ? [] : null;
  const cards: Card[] = [];
  const owner: PlayerId[] = [];
  for (const p of r.players) for (const c of r.hands[p] ?? []) { cards.push(c); owner.push(p); }
  const hasOrder = sc.constraints.some((cs) => cs.some((c) => c.k === 'order' && c.rank > r.placed));
  for (const start of r.turn === null ? r.players : [r.turn]) {
    const posers: PlayerId[] = [];
    for (let p = start, k = r.placed + 1; k <= 12; k++, p = nextTurn(r.players, p, sc)) posers.push(p);
    if (r.players.some((p) => posers.filter((x) => x === p).length !== (r.hands[p]?.length ?? 0))) continue;
    const res = solveFor(r, sc, cards, owner, posers);
    if (res) return res;
    if (!hasOrder) return null; // sans `order` à venir, le premier joueur ne change rien
  }
  return null;
}

function solveFor(r: Round, sc: Scenario, cards: Card[], owner: PlayerId[], posers: PlayerId[]): Move[] | null {
  const n = r.board.length;
  const m = cards.length;
  const full = (1 << m) - 1;
  const rankPoser = (k: number): PlayerId => posers[k - r.placed - 1] as PlayerId;

  // `order` à venir : palier -> rangs exigés ; un même rang exigé sur deux paliers est impossible.
  const demandRanks: number[][] = Array.from({ length: n }, () => []);
  const rankAt = new Map<number, number>();
  for (let q = 0; q < n; q++) {
    for (const c of sc.constraints[q] ?? []) {
      if (c.k !== 'order' || c.rank <= r.placed) continue;
      if (c.rank > 12) return null;
      if (rankAt.has(c.rank) && rankAt.get(c.rank) !== q) return null;
      rankAt.set(c.rank, q);
      if (!demandRanks[q]!.includes(c.rank)) demandRanks[q]!.push(c.rank);
    }
  }

  const allVals = [...r.board.flat().map((x) => x.card.v), ...cards.map((c) => c.v)];
  const vMax = Math.max(...allVals);
  const vMin = Math.min(...allVals);

  // Validité locale de chaque sous-ensemble pour chaque palier (tout sauf ordre des sommes, samePrev, sameCount, closest).
  const sumOf = new Int32Array(1 << m);
  const cnt = new Int32Array(1 << m);
  for (let s = 1; s <= full; s++) {
    const b = 31 - Math.clz32(s & -s);
    sumOf[s] = sumOf[s & (s - 1)]! + cards[b]!.v;
    cnt[s] = cnt[s & (s - 1)]! + 1;
  }
  const existSum = r.board.map((p) => p.reduce((a, x) => a + x.card.v, 0));
  const valid: Uint8Array[] = [];
  for (let q = 0; q < n; q++) {
    const v = new Uint8Array(1 << m);
    const exist = r.board[q] as Placed[];
    for (let s = 0; s <= full; s++) {
      const list: Placed[] = [...exist];
      for (let b = 0; b < m; b++) if (s & (1 << b)) list.push({ card: cards[b]!, player: owner[b]!, rank: 99, faceUp: false });
      v[s] = list.length > 0 && localOk(q, list, s) ? 1 : 0;
    }
    valid.push(v);
  }
  function localOk(q: number, p: Placed[], s: number): boolean {
    const vals = p.map((x) => x.card.v);
    const col = (c: string): number => p.filter((x) => x.card.c === c).length;
    const sum = vals.reduce((a, x) => a + x, 0);
    for (const c of sc.constraints[q] ?? []) {
      let ok = true;
      switch (c.k) {
        case 'count': ok = p.length === c.n; break;
        case 'countMin': ok = p.length >= c.n; break;
        case 'countMax': ok = p.length <= c.n; break;
        case 'sum': ok = sum >= c.min && sum <= c.max; break;
        case 'order':
          if (c.rank <= r.placed) ok = p.some((x) => x.rank === c.rank);
          break;
        case 'color': ok = p.every((x) => x.card.c === c.color); break;
        case 'hasColor': ok = col(c.color) >= 1; break;
        case 'colorMax': ok = col(c.color) <= c.n; break;
        case 'colorEven': ok = p.length >= 2 && col('noir') === col('blanc'); break;
        case 'parity': ok = vals.every((x) => (x % 2 === 0) === (c.parity === 'even')); break;
        case 'sumParity': ok = (sum % 2 === 0) === (c.parity === 'even'); break;
        case 'maxValue': ok = vals.every((x) => x <= c.v); break;
        case 'minValue': ok = vals.every((x) => x >= c.v); break;
        case 'contains': ok = vals.includes(c.v); break;
        case 'double': ok = new Set(vals).size < vals.length; break;
        case 'everyPlayer': { const who = new Set(p.map((x) => x.player)); ok = r.players.every((pl) => who.has(pl)); break; }
        case 'onePlayer': ok = new Set(p.filter((x) => x.player !== null).map((x) => x.player)).size <= 1; break;
        case 'holdsMax': ok = vals.includes(vMax); break;
        case 'holdsMin': ok = vals.includes(vMin); break;
        case 'samePrev': ok = q > 0; break;
        case 'sameCount': case 'closest': break; // inter-paliers : gérés dans la recherche
      }
      if (!ok) return false;
    }
    // chaque rang exigé ici doit pouvoir être tenu par une carte de son poseur posée ici
    for (const pl of r.players) {
      const need = demandRanks[q]!.filter((k) => rankPoser(k) === pl).length;
      if (need === 0) continue;
      let have = 0;
      for (let b = 0; b < m; b++) if (s & (1 << b) && owner[b] === pl) have++;
      if (have < need) return false;
    }
    return true;
  }

  // Contraintes inter-paliers.
  const desc = hasMod(sc, 'descente');
  const arete = hasMod(sc, 'arete');
  const samePrev = Array.from({ length: n }, (_, q) => (sc.constraints[q] ?? []).some((c) => c.k === 'samePrev'));
  const sameCount: Array<Array<[number, number]>> = Array.from({ length: n }, () => []); // à q : [autre palier, slot]
  const recordAt: number[][] = Array.from({ length: n }, () => []); // slots à enregistrer au palier q
  let slots = 0;
  for (let q = 0; q < n; q++) {
    for (const c of sc.constraints[q] ?? []) {
      if (c.k !== 'sameCount') continue;
      if (c.palier < 0 || c.palier >= n) return null;
      if (c.palier === q) continue;
      const [lo, hi] = q < c.palier ? [q, c.palier] : [c.palier, q];
      recordAt[lo]!.push(slots);
      sameCount[hi]!.push([lo, slots++]);
    }
  }
  const closest: Array<{ t: number; v: number }> = [];
  for (let q = 0; q < n; q++) for (const c of sc.constraints[q] ?? []) if (c.k === 'closest') closest.push({ t: q, v: c.v });
  const emptyAfter = new Int32Array(n + 1);
  const laterSum = new Int32Array(n + 1);
  for (let q = n - 1; q >= 0; q--) {
    emptyAfter[q] = emptyAfter[q + 1]! + ((r.board[q] as Placed[]).length === 0 ? 1 : 0);
    laterSum[q] = laterSum[q + 1]! + existSum[q]!;
  }

  const failed = new Set<string>();
  const chosen: number[] = [];
  // extra = [comptes sameCount enregistrés..., état de chaque closest]
  function go(q: number, mask: number, prev: number, extra: number[]): boolean {
    if (q === n) return mask === 0;
    const key = `${q},${mask},${prev},${extra.join(',')}`;
    if (failed.has(key)) return false;
    const last = q === n - 1;
    for (let sub = mask; ; sub = (sub - 1) & mask) {
      if (tryOne(q, mask, prev, extra, sub, last)) return true;
      if (sub === 0) break;
    }
    failed.add(key);
    return false;
  }
  function tryOne(q: number, mask: number, prev: number, extra: number[], sub: number, last: boolean): boolean {
    if (last && sub !== mask) return false;
    const rest = mask & ~sub;
    if (cnt[rest]! < emptyAfter[q + 1]!) return false;
    if (!valid[q]![sub]) return false;
    const s = existSum[q]! + sumOf[sub]!;
    if (q > 0) {
      if (desc ? s > prev : s < prev) return false;
      if (arete && s === prev) return false;
      if (samePrev[q] && s !== prev) return false;
    }
    // croissant : chaque palier suivant pèse au moins s (au moins s+1 avec l'arête)
    if (!desc && sumOf[rest]! + laterSum[q + 1]! < (arete ? s + 1 : s) * (n - q - 1)) return false;
    const c = (r.board[q] as Placed[]).length + cnt[sub]!;
    const next = extra.slice();
    for (const [, slot] of sameCount[q]!) if (next[slot] !== c) return false;
    for (const slot of recordAt[q]!) next[slot] = c;
    for (let i = 0; i < closest.length; i++) {
      const { t, v } = closest[i]!;
      const d = Math.abs(s - v);
      const st = next[slots + i]!;
      if (q === t) { if (d > st) return false; next[slots + i] = d; }
      else if (q < t) next[slots + i] = Math.min(st, d);
      else if (d < st) return false;
    }
    chosen.push(sub);
    if (go(q + 1, rest, s, next)) return true;
    chosen.pop();
    return false;
  }
  const init = [...Array<number>(slots).fill(-1), ...closest.map(() => NONE)];
  if (!go(0, full, 0, init)) return null;

  // Reconstruction : palier de chaque carte, puis rangs exigés d'abord, le reste dans l'ordre.
  const palierOf = new Int32Array(m);
  chosen.forEach((sub, q) => { for (let b = 0; b < m; b++) if (sub & (1 << b)) palierOf[b] = q; });
  const used = new Uint8Array(m);
  const byRank = new Map<number, number>();
  for (const [k, q] of rankAt) {
    const pl = rankPoser(k);
    const b = [...Array(m).keys()].find((i) => !used[i] && owner[i] === pl && palierOf[i] === q);
    if (b === undefined) return null; // impossible si localOk est juste
    used[b] = 1;
    byRank.set(k, b);
  }
  const moves: Move[] = [];
  for (let k = r.placed + 1; k <= 12; k++) {
    const pl = rankPoser(k);
    let b = byRank.get(k);
    if (b === undefined) {
      b = [...Array(m).keys()].find((i) => !used[i] && owner[i] === pl);
      if (b === undefined) return null;
      used[b] = 1;
    }
    moves.push({ player: pl, card: cards[b]!, palier: palierOf[b]! });
  }
  return moves;
}
