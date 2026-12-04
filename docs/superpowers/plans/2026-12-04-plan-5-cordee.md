# Cordée Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ajouter le jeu coopératif « Cordée » (campagne de 48 scénarios) à La Croisée, avec un solveur omniscient, un bot équitable et un script d'analyse/export pour mesurer la faisabilité et entraîner une IA.

**Architecture:** Plugin `plugins-src/cordee`. Toute la logique d'une manche est pure, dans `src/core.ts` (sans dépendance au moteur, hors types), réutilisée par `src/rules.ts` (campagne dans un salon, approche A) et par `scripts/analyse.ts` (exécuté directement par Node 24, qui retire les types). Les scénarios sont des données (`src/scenarios.ts`).

**Tech Stack:** TypeScript, `@webgames/sdk` (defineGame, zod, testing, simulate), vitest + jsdom, esbuild (via `webgames pack`).

**Spec:** `docs/superpowers/specs/2026-12-04-cordee-design.md`

## Global Constraints

- id `cordee`, nom « Cordée », `players {min:2,max:4}`, `durationMinutes 20`, `engineApi ^1.0.0`, version `1.0.0`, tags `["cooperatif","cartes"]`.
- 24 cartes uniques : valeurs 1 à 12 × couleurs `noir` / `blanc`. 12 distribuées (12 / nombre de joueurs chacun). 6 paliers (5 avec `eboulement`).
- Indices : budget 4 au début d'un scénario, +1 par défaite sur ce scénario, max 7 ; `silence` → 0. Changer de scénario, ou rejouer un scénario après l'avoir gagné → 4.
- Bac à sable : pas de `Math.random`, `Date`, timers ; état en JSON pur (tableaux, pas de `Map`/`Set`, pas de `undefined` dans les tableaux).
- Imports relatifs du plugin avec l'extension **`.ts`** (`allowImportingTsExtensions`), pour que `node scripts/analyse.ts` tourne sans build du plugin.
- Paliers indexés à partir de 0 dans le code et les données ; affichés « P1 » à « P6 » (index + 1).
- UI : règles de `docs/creer-un-jeu.md` §5 (variables de thème, `textContent`, boutons `type="button"`, `aria-live`, couleur jamais seule : noir `●`, blanc `○`).
- Textes affichés en français.

## Review Focus

1. **Brouillard** : tant qu'il est actif, ni la vue ni un motif de refus (`checkPlacement`) ne doivent révéler la contrainte cachée. Test : Task 3 et Task 4.
2. **Fuite d'informations cachées** : la vue d'un joueur ne contient jamais les mains des autres, la pioche restante, ni la valeur/couleur d'une carte face cachée, ni l'évaluation avant la révélation complète. Test : Task 4.
3. **Égalités** : `closest`, `holdsMax`/`holdsMin` et l'ordre croissant acceptent les égalités (sauf `arete`). Test : Task 1.
4. **Vent + premier joueur libre** : après la première pose, le joueur suivant est celui de gauche en sens antihoraire. Test : Task 3.
5. **Éboulement** : aucune donnée ne référence un palier ≥ 5 dans un scénario `eboulement`. Test : Task 2.

---

### Task 1: Plugin scaffold + types + évaluation d'un plateau

**Files:**
- Create: `plugins-src/cordee/` via `create-game`, puis `src/core.ts`, `src/core.test.ts`
- Modify: `plugins-src/cordee/manifest.json`, `plugins-src/cordee/tsconfig.json`, `package.json` (scripts `typecheck`, `pack:games`)

**Interfaces:**
- Produces (`src/core.ts`) :
```ts
export type Color = 'noir' | 'blanc';
export interface Card { v: number; c: Color }
export interface Placed { card: Card; player: PlayerId | null; rank: number; faceUp: boolean } // rocher : player null, rank 0
export type Constraint =
  | { k: 'count' | 'countMin' | 'countMax'; n: number }
  | { k: 'sum'; min: number; max: number }
  | { k: 'order'; rank: number }                      // 1..12
  | { k: 'color' | 'hasColor'; color: Color }
  | { k: 'colorMax'; color: Color; n: number }
  | { k: 'parity' | 'sumParity'; parity: 'even' | 'odd' }
  | { k: 'maxValue' | 'minValue' | 'contains'; v: number }
  | { k: 'sameCount'; palier: number }
  | { k: 'closest'; v: number }
  | { k: 'colorEven' | 'double' | 'everyPlayer' | 'onePlayer' | 'samePrev' | 'holdsMax' | 'holdsMin' };
export type Mod =
  | { k: 'descente' | 'arete' | 'silence' | 'vent' | 'eboulement' | 'bivouac' }
  | { k: 'rocher' | 'brouillard'; palier: number };
export interface Scenario { id: string; mountain: number; level: number; constraints: Constraint[][]; mods: Mod[] } // constraints.length = nombre de paliers
export interface Failure { palier: number | null; label: string }
export interface Evaluation { win: boolean; failures: Failure[] }
export const hasMod: (sc: Scenario, k: Mod['k']) => boolean;
export const palierCount: (sc: Scenario) => number; // 5 si eboulement, sinon 6
export function evaluate(board: Placed[][], sc: Scenario, players: PlayerId[]): Evaluation;
export function constraintLabel(c: Constraint): string; // ex. "somme entre 20 et 30", "contient la 1re carte posée"
```
(`PlayerId` importé en `import type` depuis `@webgames/sdk`.)

- [ ] **Step 1: Scaffold**

Run: `corepack pnpm build && node packages/sdk/dist/cli/index.js create-game cordee --name "Cordée" && corepack pnpm install`
Puis : manifest (valeurs de Global Constraints, description « Jeu coopératif : posez vos cartes face cachée sur les paliers de la montagne, et découvrez à la révélation si la cordée a réussi. »), `tsconfig.json` + `"allowImportingTsExtensions": true` et `"include": ["src", "scripts"]`, ajout de `tsc -p plugins-src/cordee` à `typecheck` et d'un `pack plugins-src/cordee --out dist/games` à `pack:games`.
Expected: `corepack pnpm vitest run plugins-src/cordee` PASS (tests du modèle).

- [ ] **Step 2: Tests d'évaluation qui échouent** (`src/core.test.ts`), avec un helper `b(...paliers: Array<Array<[v, c, player?, rank?]>>)` qui construit un `Placed[][]` et un `sc(constraints, mods?)` :
```ts
it('ordre croissant au sens large, égalité permise', () => {
  expect(evaluate(b([[1,'noir']],[[3,'noir']],[[3,'blanc']],[[4,'noir']],[[5,'noir']],[[9,'noir']]), sc([]), P).win).toBe(true);
});
it('palier vide = défaite', ...); // failure palier 2
it('arete refuse une égalité', ...);          // mêmes cartes, mods [arete] → win false
it('descente inverse l ordre', ...);
it('eboulement : 5 paliers', ...);
it.each([
  ['count', { k:'count', n:2 }, [[2,'noir'],[3,'blanc']], true],
  ['sum',   { k:'sum', min:20, max:30 }, [[12,'noir'],[7,'blanc']], false],
  ['colorMax', { k:'colorMax', color:'blanc', n:1 }, [[2,'blanc'],[3,'blanc']], false],
  ['colorEven', { k:'colorEven' }, [[2,'blanc'],[3,'noir']], true],
  ['double', { k:'double' }, [[5,'blanc'],[5,'noir']], true],
  ['sumParity', { k:'sumParity', parity:'odd' }, [[5,'blanc'],[4,'noir']], true],
  // + une ligne par code restant
])('%s', ...);
it('closest : égalité de distance acceptée', ...); // palier cible somme 8, autre palier 12, v = 10 → win
it('holdsMax compte le rocher et accepte l égalité de valeur', ...);
it('order k : la k-ième carte posée est sur ce palier', ...);
it('everyPlayer / onePlayer ignorent le rocher (player null)', ...);
it('failures portent un libellé lisible', () => { expect(...failures[0]!.label).toMatch(/P3 : somme entre 20 et 30/) });
```
- [ ] **Step 3:** Run `corepack pnpm vitest run plugins-src/cordee/src/core.test.ts` → FAIL (`evaluate` absent).
- [ ] **Step 4: Implémenter `evaluate`, `constraintLabel`, `hasMod`, `palierCount`.** `closest` : aucun autre palier n'a `|S-v|` strictement plus petit. `holdsMax`/`holdsMin` : valeur extrême sur tout le plateau, rocher compris.
- [ ] **Step 5:** Run le test → PASS. Run `corepack pnpm typecheck` → OK.
- [ ] **Step 6: Commit** `feat(cordee): squelette du plugin et évaluation d'un plateau`

### Task 2: Les 48 scénarios

**Files:**
- Create: `plugins-src/cordee/src/scenarios.ts`, `plugins-src/cordee/src/scenarios.test.ts`

**Interfaces:**
- Consumes: `Scenario`, `Constraint`, `Mod`, `palierCount` (Task 1).
- Produces: `export const MOUNTAINS: string[]` (12 noms de la spec), `export const SCENARIOS: Scenario[]` (48, ids `"1-1"` … `"12-4"`, dans l'ordre de campagne), `export const scenarioById: (id: string) => Scenario | undefined`, `export function modLabel(m: Mod): string`.

- [ ] **Step 1: Tests qui échouent**
```ts
it('48 scénarios, ids uniques dans l ordre', () => {
  expect(SCENARIOS.map((s) => s.id)).toEqual(MOUNTAINS.flatMap((_, m) => [1,2,3,4].map((l) => `${m+1}-${l}`)));
});
it('chaque référence de palier existe', ...);   // constraints.length === palierCount(sc); sameCount.palier, rocher/brouillard.palier < palierCount
it('order.rank entre 1 et 12, n et v plausibles', ...); // v 1..12 pour maxValue/minValue/contains, n 0..12
it('1-4 correspond à la spec', () => {
  expect(scenarioById('1-4')).toEqual({ id:'1-4', mountain:1, level:4, mods:[{k:'arete'}],
    constraints:[[], [{k:'colorMax',color:'blanc',n:1}], [], [{k:'closest',v:10}], [], [{k:'count',n:2}]] });
});
```
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Transcrire le tableau « Campagne » de la spec (P1 → index 0). `modLabel` : « Descente : sommes décroissantes », « Arête : pas d'égalité entre paliers voisins », etc.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `feat(cordee): campagne de 48 scénarios`

### Task 3: Mécanique d'une manche (donne, tour, pose)

**Files:**
- Modify: `plugins-src/cordee/src/core.ts`, `plugins-src/cordee/src/core.test.ts`

**Interfaces:**
- Consumes: Task 1-2. `Random` (type de `@webgames/sdk`).
- Produces:
```ts
export interface Round {
  scenario: string; players: PlayerId[];
  hands: Record<PlayerId, Card[]>;   // triées (v puis noir avant blanc)
  board: Placed[][]; placed: number; // cartes de joueurs posées (0..12)
  turn: PlayerId | null;             // null = premier joueur libre
  hintsUsed: number; budget: number;
  shown: Record<PlayerId, Card | null>; // bivouac
  revealed: number;                  // cartes retournées pendant la révélation
  evaluation: Evaluation | null;     // calculée à la 12e pose, jamais envoyée avant révélation complète
}
export function newRound(sc: Scenario, players: PlayerId[], budget: number, random: Random): Round;
export function fogged(r: Round, sc: Scenario, palier: number): boolean; // brouillard actif et placed < 6
export function checkPlacement(r: Round, sc: Scenario, player: PlayerId, card: number, palier: number, faceUp: boolean): string | null; // raison du refus
export function place(r: Round, sc: Scenario, player: PlayerId, card: number, palier: number, faceUp: boolean): void; // suppose checkPlacement null ; avance turn ; à la 12e pose remplit evaluation
export function nextTurn(players: PlayerId[], from: PlayerId, sc: Scenario): PlayerId; // horaire = index+1, vent = index-1
```

- [ ] **Step 1: Tests qui échouent**
```ts
it('donne 12 cartes réparties, 24 cartes uniques', ...);    // 2,3,4 joueurs : 6/4/3 chacun
it('rocher : une carte hors main posée face visible, rank 0', ...);
it('premier joueur libre puis horaire', ...);              // turn null → '2' pose → turn '3' → '0'
it('vent : antihoraire', ...);                             // '2' pose → turn '1'
it('refus : count/countMax dépassé', () => { expect(checkPlacement(...)).toMatch(/au plus 2 cartes/) });
it('refus : trop de paliers vides pour les cartes restantes', ...);
it('refus : order k — la k-ième carte doit aller sur son palier', ...);
it('refus : onePlayer déjà pris par un autre joueur', ...);
it('refus : indice sans budget (silence = 0)', ...);
it('brouillard : aucun refus ne vient d une contrainte cachée', ...); // palier fogged avec countMax 1 : 2e carte acceptée tant que placed < 6
it('12e pose : evaluation remplie, turn null', ...);
```
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implémenter.** Donne : mélange des 24, distribution en tour de table, rocher = première carte du reste.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `feat(cordee): donne, tour de jeu et poses`

### Task 4: Règles de la campagne (`rules.ts`)

**Files:**
- Modify: `plugins-src/cordee/src/rules.ts`, `src/rules.test.ts`, `src/simulation.test.ts` (remplacent le modèle)

**Interfaces:**
- Consumes: Task 1-3.
- Produces:
```ts
export interface State {
  phase: 'choix' | 'bivouac' | 'pose' | 'revelation';
  won: string[]; last: string | null; lastWin: boolean; budget: number;
  round: Round | null; ended: boolean;
}
export interface PublicPlaced { player: PlayerId | null; rank: number; card: Card | null } // null = face cachée non révélée
export interface View {
  phase: State['phase']; won: string[]; unlocked: string[]; budget: number;
  scenario: string | null;
  constraints: (Constraint[] | null)[];   // null = brouillard actif
  board: PublicPlaced[][];
  hand: Card[]; handCounts: Record<PlayerId, number>;
  turn: PlayerId | null; hintsLeft: number; placed: number;
  shown: Record<PlayerId, Card | null>;
  revealed: number; evaluation: Evaluation | null; // non null seulement révélation complète
}
export function roundView(s: State, player: PlayerId): View; // = playerView, réutilisée par le bot
```
Actions (payloads zod) :
- `choisir { scenario: string }` (phase `choix`, scénario débloqué : 1er, ou précédent dans `won`, ou déjà gagné). Budget : 4 si `scenario !== last || lastWin`, sinon inchangé ; `silence` → 0. Passe en `bivouac` si le mod existe, sinon `pose`.
- `terminer {}` (phase `choix`) → `ended = true`.
- `montrer { card: number }` (phase `bivouac`, une fois par joueur) ; quand tous ont montré → `pose`.
- `poser { card: number; palier: number; faceUp: boolean }` (phase `pose`) → `ctx.invalid(checkPlacement(...))` si refus ; à la 12e → `revelation`.
- `suivant {}` (phase `revelation`, `revealed < total`) : +1 carte, ordre palier 0 → n, puis rang.
- `continuer {}` (révélation complète) : met à jour `won`/`last`/`lastWin`, défaite → `budget = min(7, budget+1)` (hors silence), → `choix`.
Actifs : tous les joueurs en `choix`, `revelation`, en `pose` tant que `turn === null` ; ceux qui n'ont pas montré en `bivouac` ; sinon `[turn]`.
`endIf` : `ended` → `{ winners: won.length === 48 ? players : [], scores: { [p]: won.length } }`.

- [ ] **Step 1: Tests qui échouent** (`createTestMatch(rules, { players: 3 })`, états forcés en mutant `m.state`) :
```ts
it('seul 1-1 est débloqué au départ', ...);
it('choisir un scénario verrouillé est refusé', ...);
it('tout joueur peut poser la première carte, puis horaire', ...);
it('la vue ne contient ni mains adverses ni cartes face cachée', () => {
  const v = m.view('0').view; expect(JSON.stringify(v)).not.toContain(JSON.stringify(m.state.round!.hands['1']![0]));
  expect(v.board.flat().every((p) => p.card === null || p.player === null)).toBe(true);
});
it('brouillard : constraints[p] null avant la 6e pose, visible ensuite', ...);
it('evaluation null tant que la révélation n est pas complète', ...);
it('défaite → budget +1 (max 7) sur le même scénario ; victoire → scénario suivant débloqué, budget 4', ...);
it('terminer met fin à la partie', ...);
it('legalActions = exactement les coups acceptés', () => { /* pour 30 états d'une partie aléatoire : chaque legal passe, un échantillon d'illégaux est refusé */ });
```
`simulation.test.ts` : comme Murmures, 300 parties × 2/3/4 joueurs au bot aléatoire, toutes finissent (via `terminer`) et se rejouent à l'identique (`replaySteps`, `replay`).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implémenter** `rules.ts` (`defineGame`, inférence des payloads).
- [ ] **Step 4:** Run `corepack pnpm vitest run plugins-src/cordee` → PASS.
- [ ] **Step 5: Commit** `feat(cordee): règles de la campagne`

### Task 5: Solveur omniscient

**Files:**
- Create: `plugins-src/cordee/src/solver.ts`, `src/solver.test.ts`

**Interfaces:**
- Consumes: `Round`, `Scenario`, `evaluate`, `nextTurn`.
- Produces: `export interface Move { player: PlayerId; card: Card; palier: number }` ; `export function solve(r: Round, sc: Scenario): Move[] | null` : les poses restantes, dans l'ordre de jeu, qui gagnent, ou `null`. Utilise les mains réelles ; ignore indices, brouillard, bivouac.

Algorithme (non déterminé par les tests) :
- Pour chaque premier joueur possible (si `turn === null`, sinon le seul), le rang de chaque pose future fixe son poseur. Une contrainte `order k` non encore jouée devient « le palier contient une carte de `poseur(k)` » ; si plusieurs `order` tombent sur le même joueur, le palier doit contenir au moins autant de ses cartes que de demandes.
- `holdsMax`/`holdsMin` deviennent locales : toutes les cartes finissent posées, l'extrême est connu dès la donne.
- `closest v` : boucle externe sur la distance `D` du palier cible ; le cible doit avoir `|S-v| = D`, les autres `|S-v| ≥ D`.
- Recherche palier par palier (0 → n) sur les sous-ensembles des cartes restantes (masque 12 bits), somme non décroissante (ou décroissante / stricte selon mods), mémo sur `(palier, masque, somme précédente, nombre de cartes du palier référencé par sameCount)`. Élagage : cartes restantes ≥ paliers restants.
- Reconstruire l'ordre : pour chaque joueur, les cartes demandées par `order` à leur rang, les autres dans n'importe quel ordre.

- [ ] **Step 1: Tests qui échouent**
```ts
it('trouve une solution sans contrainte et elle gagne', () => { // rejoue les Move avec place() → evaluation.win true
});
it('null quand impossible', ...);           // ex. P1 sum 1..2 avec une main sans 1 ni 2
it('respecte order 1 en choisissant le premier joueur', ...);
it('closest et holdsMax', ...);
it('partiellement joué : complète à partir de l état', ...);
it('toute solution rejouée gagne (200 donnes, 6 scénarios variés)', ...);
it('rapide : 50 donnes de 12-4 à 4 joueurs en moins de 5 s', ...);
```
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implémenter. **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `feat(cordee): solveur omniscient`

### Task 6: Bot équitable, simulation et export

**Files:**
- Create: `plugins-src/cordee/src/bot.ts`, `src/bot.test.ts`, `plugins-src/cordee/scripts/analyse.ts`

**Interfaces:**
- Consumes: `roundView`/`View` (Task 4), `solve`, `newRound`, `place`, `SCENARIOS`.
- Produces:
  - `export function fairMove(view: View, sc: Scenario, players: PlayerId[], me: PlayerId, random: Random, samples: number): { card: number; palier: number }` : ne reçoit **que** la vue. Monte Carlo : pour chaque coup légal (cartes identiques dédupliquées), `samples` mondes tirés parmi les cartes non vues (24 − sa main − cartes visibles), coup appliqué, `solve` ; coup au meilleur taux, égalité tranchée par `random`. Ne joue pas d'indice (v1) ; ignore le bivouac (v1).
  - `export const fairBot: Bot` (adaptateur `@webgames/sdk/simulate`, ne lit pas `state`) : en `choix` choisit le premier scénario débloqué non gagné, sinon `terminer` ; en `revelation` `suivant`/`continuer`.
  - Script : `node plugins-src/cordee/scripts/analyse.ts [--players 2,3,4] [--games 500] [--bot-games 20] [--samples 8] [--scenario 3-2] [--seed cordee] [--out manches.jsonl] [--workers N]` (prérequis : `corepack pnpm build`).
    **Parallèle** : `worker_threads`, `--workers` par défaut `os.availableParallelism() - 1` ; une tâche = un couple (scénario, nombre de joueurs), distribuée au premier worker libre ; le même fichier sert de worker (`isMainThread`). Résultats triés dans l'ordre de campagne : la sortie est identique quel que soit le nombre de workers (les seeds ne dépendent que de scénario/joueurs/index).
    Si c'est encore trop lent pour itérer : tâche ultérieure « portage Rust du solveur et du bot », avec test croisé TS/Rust sur les mêmes seeds. Pour chaque scénario × nombre de joueurs : `--games` donnes seedées `${seed}:${id}:${n}:${i}` → plafond (solve sur la donne) ; `--bot-games` donnes → manche jouée par `fairMove` pour chaque joueur. Sortie Markdown :
    `| scénario | joueurs | plafond % | bot % | écart |` + progression sur stderr.
    `--out` : une ligne JSON par manche jouée : `{ scenario, players, seed, bot: 'plafond'|'equitable', hands, moves: [{rank, player, card, palier, faceUp}], win, failures }`.

- [ ] **Step 1: Tests qui échouent**
```ts
it('fairMove renvoie un coup légal', ...);
it('fairMove ne dépend pas des cartes cachées', () => { // deux rounds identiques sauf mains adverses → même coup à seed égal
});
it('le bot gagne 1-1 au moins une fois sur 10 donnes à 2 joueurs', ...);
it('simulate(fairBot) termine une campagne courte (maxSteps 2000)', ...);
```
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implémenter `bot.ts` puis `scripts/analyse.ts`.
- [ ] **Step 4:** Run tests → PASS ; `corepack pnpm build && node plugins-src/cordee/scripts/analyse.ts --scenario 1-1 --games 50 --bot-games 5` affiche un tableau de 3 lignes ; la même commande avec `--workers 1` puis `--workers 4` donne une sortie identique (`diff`) ; noter les durées du plafond complet (`--bot-games 0`) et d'un run bot complet dans le message de commit.
- [ ] **Step 5: Commit** `feat(cordee): bot équitable, script d'analyse et export JSONL`

### Task 7: Calibrage de la campagne

**Files:**
- Modify: `plugins-src/cordee/src/scenarios.ts` (valeurs seulement), `src/scenarios.test.ts` (test 1-4 si ses valeurs changent)
- Create: `docs/cordee-analyse.md`

- [ ] **Step 1:** Run `node plugins-src/cordee/scripts/analyse.ts --bot-games 0 > docs/cordee-analyse.md` (plafond seul, rapide).
- [ ] **Step 2:** Ajuster les **valeurs** (bornes de sommes, n, v, rangs, paliers ciblés) sans changer la famille vedette ni le nombre de contraintes, jusqu'à : plafond (moyenne des 3 nombres de joueurs) décroissant à ±5 points près d'environ 95 % (1-1) à environ 40 % (12-4) ; aucun scénario sous 20 % à aucun nombre de joueurs ; aucun palier de difficulté (deux niveaux consécutifs à plus de 15 points d'écart).
- [ ] **Step 3:** Ajouter à `scenarios.test.ts` : `it('chaque scénario est gagnable', ...)` → pour chaque scénario et 2/3/4 joueurs, au moins une donne sur 20 a une solution.
- [ ] **Step 4:** Run complet (`--bot-games 20`) → `docs/cordee-analyse.md` (tableau final, commande et date en tête).
- [ ] **Step 5:** Mettre à jour le tableau « Campagne » de la spec avec les valeurs finales.
- [ ] **Step 6: Commit** `feat(cordee): calibrage des 48 scénarios`

### Task 8: Interface, vignette, empaquetage

**Files:**
- Modify: `plugins-src/cordee/ui/index.html`, `ui/main.ts`, `ui/style.css`, `ui/main.test.ts`, `plugins-src/cordee/thumbnail.svg`

**Interfaces:**
- Consumes: `View`, `Card`, `constraintLabel`, `modLabel`, `SCENARIOS`, `MOUNTAINS`.
- Produces: `export function mount(root: HTMLElement, client: GameClient<View>): void`.

Écrans :
- **choix** : 12 montagnes × 4 niveaux ; bouton par scénario débloqué (`aria-label` « Montagne 3, niveau 2 : Les Jumelles »), badge « gagné » ; scénario en cours mis en avant avec son budget d'indices (« Réessayer : 5 indices ») ; bouton « Terminer la campagne » (deux clics : le premier change le libellé en « Confirmer »).
- **bivouac** : choisir la carte à montrer ; cartes montrées par les autres visibles.
- **pose** : paliers empilés, P1 en bas ; chaque palier liste ses contraintes (`constraintLabel`, « ? » si brouillard) et ses cartes (face cachée : rang + pseudo du poseur ; visible : valeur + `●`/`○`) ; modificateurs en bandeau (`modLabel`) ; main en bas ; sélection carte → clic palier ; case « face visible (indice) — n restants » ; zone `aria-live` « À Sacha de jouer » / « Premier joueur libre ».
- **revelation** : bouton « Suivant » qui retourne une carte (classe CSS d'animation de retournement) ; à la fin bandeau « Sommet atteint ! » ou « La cordée a chuté », liste des `failures`, bouton « Continuer ».
- Refus : `client.onError` → `.wg-toast` `role="alert"`.

- [ ] **Step 1: Tests qui échouent** (jsdom, sur le modèle de `plugins-src/murmures/ui/main.test.ts`) :
```ts
it('choix : seul le scénario 1-1 est cliquable et envoie choisir', ...);
it('pose : carte puis palier envoie poser {card, palier, faceUp:false}', ...);
it('carte face cachée affiche le rang et le pseudo, jamais de valeur', ...);
it('brouillard affiche « ? »', ...);
it('révélation : Suivant envoie suivant ; fin affiche les échecs et Continuer', ...);
it('les pseudos passent par textContent', ...); // pseudo '<img src=x>' rendu littéralement
```
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implémenter UI + style (variables de thème uniquement) + vignette originale (montagne stylisée à 6 paliers, aucune horloge).
- [ ] **Step 4:** Run `corepack pnpm test && corepack pnpm typecheck && corepack pnpm lint && corepack pnpm build && corepack pnpm pack:games` → tout vert, `dist/games/cordee-1.0.0.zip` présent.
- [ ] **Step 5:** Vérif manuelle : lancer le site (`docs/dev.md`), ouvrir deux onglets, jouer 1-1 jusqu'à la révélation.
- [ ] **Step 6: Commit** `feat(cordee): interface et empaquetage`
