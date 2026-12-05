import type { PlayerId } from '@webgames/sdk';

export type Perso = 'duelliste' | 'garde' | 'espionne' | 'pretendant' | 'comtesse' | 'comedien' | 'poison' | 'decret' | 'traquenard' | 'complot';

export const PERSOS: Record<Perso, { name: string; text: string }> = {
  duelliste: { name: 'Duelliste', text: 'Élimine le premier ou le dernier invité du cortège, au choix.' },
  garde: { name: 'Garde', text: 'Élimine un invité voisin.' },
  espionne: { name: 'Espionne', text: 'Vole 1 Faveur au propriétaire d’un invité voisin.' },
  pretendant: { name: 'Prétendant', text: 'Gagne 2 Faveur s’il n’y a aucun autre Prétendant démasqué dans le cortège.' },
  comtesse: { name: 'Comtesse', text: 'Gagne 1 Faveur, plus 1 par invité voisin de sa maison.' },
  comedien: { name: 'Comédien', text: 'Copie l’action d’un invité voisin démasqué (jamais un Comédien).' },
  poison: { name: 'Poison', text: 'Élimine n’importe quel invité du dessus, lui-même compris, puis quitte le bal.' },
  decret: { name: 'Décret', text: 'Déplace un autre invité du dessus où vous voulez dans le cortège, puis quitte le bal.' },
  traquenard: { name: 'Traquenard', text: 'Éliminé masqué : l’invité qui l’a visé quitte le bal et son maître gagne 4 Faveur. Démasqué : gagne 1 Faveur puis quitte le bal.' },
  complot: { name: 'Complot', text: 'Démasqué : rapporte le double de la Faveur posée dessus, puis quitte le bal.' },
};

export const HOUSES: readonly { name: string; color: string }[] = [
  { name: 'Émeraude', color: '#2F8F72' },
  { name: 'Saphir', color: '#3D63B8' },
  { name: 'Rubis', color: '#C23B4A' },
  { name: 'Ambre', color: '#C77E1F' },
  { name: 'Améthyste', color: '#8A5BB8' },
];

export interface Invite { id: number; p: Perso; house: number; owner: PlayerId; masked: boolean; favor: number }
/** Piles de gauche à droite (index 0 = tout à gauche) ; dernier élément d'une pile = dessus. */
export type Cortege = Invite[][];
export type Where = { k: 'gauche' } | { k: 'droite' } | { k: 'centre' } | { k: 'pile'; i: number };

export const top = (c: Cortege, i: number): Invite => c[i]!.at(-1)!;

/** Emplacements où `house` peut poser : centre au tout début, sinon les bouts ; dès la manche 2, aussi sur ses propres piles. */
export function placeOptions(c: Cortege, house: number, round: number): Where[] {
  if (c.length === 0) return [{ k: 'centre' }];
  const w: Where[] = [{ k: 'gauche' }, { k: 'droite' }];
  if (round >= 2) c.forEach((_, i) => { if (top(c, i).house === house) w.push({ k: 'pile', i }); });
  return w;
}

export function place(c: Cortege, inv: Invite, w: Where): void {
  if (w.k === 'gauche') c.unshift([inv]);
  else if (w.k === 'pile') c[w.i]!.push(inv);
  else c.push([inv]); // droite, centre
}

/** Choix d'une action. target/copy = index de pile ; to = index d'insertion (0..piles restantes) pour le Décret. */
export type Choice = { target?: number; copy?: number; to?: number };

const neighbours = (c: Cortege, i: number) => [i - 1, i + 1].filter((j) => j >= 0 && j < c.length);
const each = (n: number) => Array.from({ length: n }, (_, k) => k);

/** Options de l'action `p` jouée depuis la pile i. [{}] = aucune décision à prendre ; [] = impossible. */
function own(p: Perso, c: Cortege, i: number): Choice[] {
  switch (p) {
    case 'duelliste': return [...new Set([0, c.length - 1])].map((target) => ({ target }));
    case 'garde': case 'espionne': return neighbours(c, i).map((target) => ({ target }));
    case 'poison': return each(c.length).map((target) => ({ target }));
    case 'decret': // ponytail: un Décret seul dans le cortège ne fait rien (il reste) ; règle muette
      return each(c.length).filter((k) => k !== i).flatMap((target) => {
        const base = each(c.length).filter((k) => !(k === target && c[k]!.length === 1));
        const seen = new Set<string>(); // deux places qui donnent le même cortège une fois le Décret parti : une seule question
        return each(base.length + 1).map((to) => ({ target, to })).filter(({ to }) => {
          const arr: number[] = [...base];
          arr.splice(to, 0, -1);
          const key = (c[i]!.length === 1 ? arr.filter((k) => k !== i) : arr).join();
          return !seen.has(key) && !!seen.add(key);
        });
      });
    default: return [{}]; // prétendant, comtesse, traquenard, complot (comédien traité à part)
  }
}

/** Choix possibles pour l'action de la carte du dessus en i (face visible). [] = rien à faire (la carte reste). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- `scores` gardé pour l'interface : l'Espionne reste ciblable à 0 Faveur (elle ne vole rien)
export function choices(c: Cortege, i: number, _scores: Record<string, number>): Choice[] {
  const me = top(c, i);
  if (me.p !== 'comedien') return own(me.p, c, i);
  return neighbours(c, i).filter((j) => !top(c, j).masked && top(c, j).p !== 'comedien')
    .flatMap((copy) => own(top(c, copy).p, c, i).map((o) => ({ copy, ...o })));
}

/** Démasque la carte en i : la Faveur posée dessus va à son propriétaire (sauf Traquenard : perdue). Renvoie la Faveur encaissée (à passer à `act`). */
export function unmask(s: { c: Cortege; scores: Record<string, number> }, i: number): number {
  const v = top(s.c, i);
  const gained = v.p === 'traquenard' ? 0 : v.favor; // Traquenard démasqué : sa Faveur est perdue
  v.masked = false;
  v.favor = 0;
  s.scores[v.owner] = (s.scores[v.owner] ?? 0) + gained;
  return gained;
}

/** Applique l'action (carte face visible en i). Ne touche pas au curseur de résolution. Renvoie des lignes de journal. */
export function act(s: { c: Cortege; scores: Record<string, number>; out: Invite[]; ally: (a: number, b: number) => boolean; leftAt?: number },
  i: number, ch: Choice, gained: number): string[] {
  const { c } = s;
  const me = top(c, i);
  const log: string[] = [];
  const nm = (v: Invite) => `${PERSOS[v.p].name} (${HOUSES[v.house]!.name})`;
  const gain = (owner: PlayerId, n: number) => { s.scores[owner] = (s.scores[owner] ?? 0) + n; };
  const detach = (v: Invite) => {
    const k = c.findIndex((pile) => pile.at(-1) === v);
    if (k < 0) return false;
    c[k]!.pop();
    if (c[k]!.length === 0) c.splice(k, 1);
    return true;
  };
  const leave = (v: Invite) => {
    const k = c.findIndex((pile) => pile.at(-1) === v);
    const gone = k >= 0 && c[k]!.length === 1;
    if (!detach(v)) return false;
    // s.leftAt : piles à gauche de la carte en cours au moment où elle part (un Traquenard à gauche qui part après la décale)
    if (v === me) { if (gone) s.leftAt = k; } else if (gone && s.leftAt !== undefined && k < s.leftAt) s.leftAt--;
    v.masked = false; v.favor = 0;
    s.out.push(v);
    return true;
  };
  const eliminate = (v: Invite) => {
    if (v.p === 'traquenard' && v.masked) {
      if (s.ally(v.house, me.house) && v.house !== me.house) { leave(v); log.push(`${nm(v)} est éliminé sans effet.`); return; }
      leave(me); gain(v.owner, 4); leave(v);
      log.push(`Traquenard (${HOUSES[v.house]!.name}) : ${nm(me)} quitte le bal, sa maison gagne 4 Faveur.`);
      return;
    }
    leave(v); gain(me.owner, 1);
    log.push(`${nm(me)} élimine ${nm(v)}.`);
  };
  const p = me.p === 'comedien' ? (ch.copy === undefined ? undefined : top(c, ch.copy).p) : me.p;
  const tgt = ch.target === undefined ? undefined : top(c, ch.target);
  const mover = p === 'decret' && ch.target !== undefined ? top(c, ch.target) : undefined;
  switch (p) {
    case 'duelliste': case 'garde': case 'poison': if (tgt) eliminate(tgt); break;
    case 'espionne': if (tgt && tgt.owner === me.owner) log.push(`${nm(me)} ne vole rien.`);
    else if (tgt) {
      const n = Math.min(1, s.scores[tgt.owner] ?? 0);
      s.scores[tgt.owner] = (s.scores[tgt.owner] ?? 0) - n; gain(me.owner, n);
      log.push(`${nm(me)} vole ${n} Faveur à la maison ${HOUSES[tgt.house]!.name}.`);
    } break;
    case 'pretendant': if (!c.some((pile, j) => j !== i && !top(c, j).masked && top(c, j).p === me.p)) { gain(me.owner, 2); log.push(`${nm(me)} gagne 2 Faveur.`); } break;
    case 'comtesse': {
      const n = 1 + neighbours(c, i).filter((j) => top(c, j).house === me.house).length;
      gain(me.owner, n); log.push(`${nm(me)} gagne ${n} Faveur.`); break;
    }
    case 'decret': if (mover) {
      detach(mover); // la carte dessous redevient le dessus ; le déplacé repart seul, intact
      c.splice(ch.to ?? c.length, 0, [mover]);
      log.push(`${nm(me)} déplace ${mover.masked ? `une carte (${HOUSES[mover.house]!.name})` : nm(mover)}.`);
    } break;
    case 'traquenard': gain(me.owner, 1); log.push(`${nm(me)} gagne 1 Faveur.`); break;
    case 'complot': gain(me.owner, gained); log.push(`${nm(me)} gagne encore ${gained} Faveur.`); break;
  }
  if (p === 'poison' || p === 'decret' || p === 'traquenard' || p === 'complot') {
    if (leave(me)) { log.push(`${nm(me)} quitte le bal.`); }
  }
  return log;
}

/** Prochaine pile à résoudre : la plus à gauche, dessus non résolu (ids), position ≥ last. null = fin. */
export function nextToResolve(c: Cortege, resolved: number[], last: number): number | null {
  for (let i = Math.max(0, last); i < c.length; i++) if (!resolved.includes(top(c, i).id)) return i;
  return null;
}
