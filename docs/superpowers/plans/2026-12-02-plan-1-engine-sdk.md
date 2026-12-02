# Plan 1 — Moteur + SDK : Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un moteur de règles pur et un SDK (toolkit, harnais de test, simulation/rejeu, CLI `pack`) avec lesquels on peut écrire, tester, simuler et empaqueter un jeu en `.zip` — sans serveur.

**Architecture:** Monorepo pnpm. `@webgames/engine` = fonctions pures (état de match, application d'action, vue par joueur, rejeu, RNG à graine), zéro I/O, zéro dépendance runtime. `@webgames/sdk` = ce qu'un plugin importe (ré-exports moteur, `z`, toolkit, harnais, simulate/replay, schéma de manifeste) + CLI `webgames`. Un morpion de test (`fixtures/tictactoe`) prouve la chaîne de bout en bout.

**Tech Stack:** Node 24 LTS, pnpm 10 workspaces, TypeScript 5 strict (ESM), Vitest, zod 4, `@standard-schema/spec` (types), esbuild, yazl, ESLint (typescript-eslint, flat config).

**Spec:** `docs/superpowers/specs/2026-12-02-webgames-design.md`

**Suite :** Plan 2 = serveur (installer, sandbox, rooms, SQLite, transport, export). Plan 3 = client SDK + web + thème. Plan 4 = plugins Uno & Codenames + Docker + doc « créer un jeu ».

## Global Constraints

- `@webgames/engine` n'a **aucune** dépendance runtime (types uniquement) et n'importe ni `node:*` ni DOM.
- Rien dans `packages/` n'importe `plugins-src/`.
- `ENGINE_API_VERSION = '1.0.0'` (semver) exporté par le moteur.
- Hasard uniquement via `ctx.random` ; `Math.random`/`Date.now` lèvent une erreur sous `deterministic()`.
- Même graine + mêmes actions + même version = même état, bit pour bit (`JSON.stringify` identique).
- Identifiant de plugin : `/^[a-z0-9-]{1,40}$/`. Version : semver.
- Manifeste : champs `id, name, version, engineApi, players{min,max}, durationMinutes, description, tags, entry{rules,ui}, thumbnail` (voir spec).
- TypeScript `strict: true`, `noUncheckedIndexedAccess: true`, ESM partout.
- **Commits atomiques** : un commit par étape « Commit », message conventionnel, terminé par
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Payload qui passe le schéma mais action jouée par un joueur non actif → `NOT_ACTIVE`, état inchangé (Task 3).
2. `apply` qui mute le draft *puis* appelle `ctx.invalid()` → l'état d'origine reste intact (Task 3).
3. Action envoyée après la fin de partie → `GAME_OVER` (Task 3).
4. Simulation où `legalActions` renvoie `[]` sans fin de partie, ou boucle infinie → erreur explicite `STALLED` / `MAX_STEPS`, pas de blocage (Task 7).
5. Schéma asynchrone (Standard Schema qui renvoie une Promise) → `INVALID_PAYLOAD` explicite, jamais d'état corrompu (Task 3).

---

## File Structure

```
package.json · pnpm-workspace.yaml · tsconfig.base.json · vitest.config.ts · eslint.config.js · .gitignore
.github/workflows/ci.yml
packages/engine/
  package.json · tsconfig.json
  src/index.ts        ré-exports publics
  src/types.ts        tous les types du contrat
  src/random.ts       PRNG sfc32 sérialisable
  src/match.ts        createMatch, applyAction, viewFor
  src/replay.ts       replay
  src/deterministic.ts
  test/*.test.ts      + test/fixtures/counter.ts (jeu minimal de test)
packages/sdk/
  package.json · tsconfig.json
  src/index.ts        ré-exports engine + z + toolkit
  src/toolkit/deck.ts · src/toolkit/teams.ts
  src/testing.ts      harnais
  src/simulate.ts     simulate, replaySteps, randomBot
  src/manifest.ts     schéma zod du manifeste
  src/cli/index.ts    bin `webgames`
  src/cli/pack.ts · src/cli/simulate.ts · src/cli/replay.ts · src/cli/create-game.ts
  template/           squelette copié par create-game
  test/*.test.ts      + test/fixtures/tictactoe/ (plugin complet de test)
```

---

### Task 1: Monorepo, outillage, CI

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `vitest.config.ts`, `eslint.config.js`, `.gitignore`, `.github/workflows/ci.yml`, `packages/engine/{package.json,tsconfig.json,src/index.ts}`, `packages/sdk/{package.json,tsconfig.json,src/index.ts}`, `packages/engine/test/smoke.test.ts`

**Interfaces:**
- Produces: scripts racine `pnpm test` (vitest run), `pnpm typecheck` (`tsc -b`), `pnpm lint`. Packages `@webgames/engine`, `@webgames/sdk` (`workspace:*`), `"type": "module"`, exports `./src/index.ts` en dev (TS via Vitest) et build `tsc -b` → `dist/`.

- [ ] **Step 1:** `pnpm-workspace.yaml` : `packages: ['packages/*', 'plugins-src/*']`. Racine `package.json` privée, `"packageManager": "pnpm@10"`, `"engines": {"node": ">=24"}`. `.gitignore` : `node_modules dist data *.zip coverage`.
- [ ] **Step 2:** `tsconfig.base.json` : `strict`, `noUncheckedIndexedAccess`, `module/moduleResolution: NodeNext`, `target: ES2023`, `composite: true`, `declaration: true`. Chaque package étend la base ; `sdk` référence `engine`.
- [ ] **Step 3:** Test `packages/engine/test/smoke.test.ts` : `expect(ENGINE_API_VERSION).toBe('1.0.0')` ; export dans `src/index.ts`.
- [ ] **Step 4:** Run `pnpm install && pnpm test && pnpm typecheck && pnpm lint` → tout PASS.
- [ ] **Step 5:** `.github/workflows/ci.yml` : Node 24, pnpm, `install --frozen-lockfile`, `typecheck`, `lint`, `test`.
- [ ] **Step 6: Commit** `chore: monorepo pnpm, TS strict, vitest, eslint, CI`

---

### Task 2: RNG à graine sérialisable

**Files:** Create `packages/engine/src/random.ts`, Test `packages/engine/test/random.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type RngState = [number, number, number, number];
  export interface Random { int(maxExclusive: number): number; float(): number;
    shuffle<T>(items: readonly T[]): T[]; pick<T>(items: readonly T[]): T; }
  export function seedToRngState(seed: string): RngState;
  export function createRandom(state: RngState): { random: Random; state(): RngState };
  ```

- [ ] **Step 1: Tests**
  - `same seed → same sequence` : deux `createRandom(seedToRngState('abc'))`, 100 `float()` identiques.
  - `different seeds differ` : `'abc'` vs `'abd'` → premières valeurs différentes.
  - `state round-trip` : tirer 10 valeurs, `state()`, recréer, les 10 suivantes égales à celles de l'original.
  - `int bounds` : 10 000 tirages `int(6)` ∈ [0,5] et les 6 valeurs apparaissent.
  - `shuffle is pure` : l'entrée n'est pas mutée ; même multiset en sortie.
  - `int(0)` et `pick([])` lèvent `RangeError`.
- [ ] **Step 2:** Run `pnpm vitest run packages/engine/test/random.test.ts` → FAIL.
- [ ] **Step 3:** Implémenter : sfc32 (4 × uint32) ; `seedToRngState` via cyrb128 ; `int` par rejet (pas de biais modulo) ; `shuffle` Fisher-Yates sur copie.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `feat(engine): PRNG sfc32 à graine sérialisable`

---

### Task 3: Contrat de jeu + application d'action

**Files:** Create `packages/engine/src/types.ts`, `src/match.ts`, `test/fixtures/counter.ts`, Test `test/match.test.ts`

**Interfaces:**
- Consumes: Task 2.
- Produces (`types.ts`, tous exportés par `index.ts`) :
  ```ts
  import type { StandardSchemaV1 } from '@standard-schema/spec';
  export type PlayerId = string;                       // sièges "0".."n-1"
  export interface GameResult { winners: PlayerId[]; scores?: Record<PlayerId, number> }
  export interface ActionIntent { name: string; payload: unknown }
  export interface LoggedAction extends ActionIntent { player: PlayerId }
  export interface TurnContext { readonly players: readonly PlayerId[]; readonly random: Random;
    readonly active: readonly PlayerId[]; setActive(players: readonly PlayerId[]): void;
    nextPlayer(from: PlayerId, step?: number): PlayerId; }   // step négatif = sens inverse, modulo
  export interface ActionContext extends TurnContext { readonly player: PlayerId; invalid(reason: string): never }
  export interface ActionDef<S, P> { schema: StandardSchemaV1<unknown, P>; apply(draft: S, payload: P, ctx: ActionContext): void }
  export interface GameDefinition<S, V = S> {
    setup(ctx: TurnContext): S;                         // active par défaut = [players[0]]
    actions: Record<string, ActionDef<S, any>>;
    playerView(state: S, player: PlayerId): V;
    endIf?(state: S): GameResult | undefined;
    legalActions?(state: S, player: PlayerId): ActionIntent[];
  }
  export interface MatchState<S> { game: S; players: PlayerId[]; active: PlayerId[]; seq: number; rng: RngState; result?: GameResult }
  export type ActionErrorCode = 'GAME_OVER' | 'NOT_ACTIVE' | 'UNKNOWN_ACTION' | 'INVALID_PAYLOAD' | 'INVALID_MOVE';
  export type ApplyResult<S> = { ok: true; match: MatchState<S> } | { ok: false; error: { code: ActionErrorCode; message: string } };
  export interface PlayerView<V> { view: V; me: PlayerId; active: PlayerId[]; seq: number; result?: GameResult }
  ```
- Produces (`match.ts`) :
  ```ts
  export function defineGame<S, V = S>(def: GameDefinition<S, V>): GameDefinition<S, V>;
  export function createMatch<S>(def: GameDefinition<S, unknown>, opts: { playerCount: number; seed: string }): MatchState<S>;
  export function applyAction<S>(def: GameDefinition<S, unknown>, match: MatchState<S>, player: PlayerId, intent: ActionIntent): ApplyResult<S>;
  export function viewFor<S, V>(def: GameDefinition<S, V>, match: MatchState<S>, player: PlayerId): PlayerView<V>;
  ```
- Fixture `counter.ts` : état `{ totals: Record<PlayerId, number> }`, action `add { n: 1..3 }` (schéma zod — zod en devDependency du moteur pour les tests uniquement), joue à tour de rôle, `invalid` si `n === 3 && totals[player] === 0`, fin quand un total ≥ 10, `playerView` masque les totaux des autres, `legalActions` liste `n` valides.

- [ ] **Step 1: Tests** (`match.test.ts`, avec `counter`, 2 joueurs, seed `'s'`)
  - `createMatch` → `players ['0','1']`, `active ['0']`, `seq 0`, pas de `result`.
  - action valide par `'0'` → `ok`, `seq 1`, `active ['1']`, et l'objet `match` d'entrée est inchangé (deep equal avant/après).
  - `'1'` joue alors que `'0'` est actif → `NOT_ACTIVE`.
  - nom inconnu → `UNKNOWN_ACTION` ; payload `{n: 9}` → `INVALID_PAYLOAD`.
  - action dont `apply` mute le draft puis `ctx.invalid('nope')` → `INVALID_MOVE`, message `'nope'`, match d'origine intact.
  - schéma async (objet Standard Schema dont `validate` renvoie une Promise) → `INVALID_PAYLOAD` message contenant `async`.
  - total ≥ 10 → `result.winners` = gagnant, `active []` ; action suivante → `GAME_OVER`.
  - `viewFor(…, '1')` ne contient pas le total de `'0'`.
  - `nextPlayer('0', -1)` avec 3 joueurs → `'2'`.
- [ ] **Step 2:** Run `pnpm vitest run packages/engine/test/match.test.ts` → FAIL.
- [ ] **Step 3:** Implémenter `match.ts` : `structuredClone(match)` comme draft ; RNG recréé depuis `match.rng` puis réécrit ; `ctx.invalid` lève une `InvalidMoveError` interne capturée ; `endIf` après chaque action réussie.
- [ ] **Step 4:** Run → PASS. `pnpm typecheck` → PASS.
- [ ] **Step 5: Commit** `feat(engine): contrat GameDefinition, createMatch, applyAction, viewFor`

---

### Task 4: Rejeu + garde de déterminisme

**Files:** Create `packages/engine/src/replay.ts`, `src/deterministic.ts`, Test `test/replay.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export function replay<S>(def: GameDefinition<S, unknown>, opts: { playerCount: number; seed: string }, actions: readonly LoggedAction[]): MatchState<S>;
  // lève ReplayError { index: number; code: ActionErrorCode } si une action échoue
  export class ReplayError extends Error { index: number; code: ActionErrorCode }
  export function deterministic<T>(fn: () => T): T;   // Math.random / Date.now / new Date() sans arg lèvent pendant fn, restaurés après (même si fn lève)
  ```

- [ ] **Step 1: Tests**
  - jouer 6 actions via `applyAction`, `replay` des mêmes → `JSON.stringify` égal.
  - journal avec action illégale en index 2 → `ReplayError` `index 2`.
  - `deterministic(() => Math.random())` lève ; après l'appel `Math.random()` refonctionne ; idem si `fn` lève.
  - `deterministic(() => Date.now())` lève.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implémenter. **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `feat(engine): replay et garde de déterminisme`

---

### Task 5: SDK — ré-exports + toolkit (deck, équipes)

**Files:** Create `packages/sdk/src/index.ts`, `src/toolkit/deck.ts`, `src/toolkit/teams.ts`, Test `packages/sdk/test/toolkit.test.ts`

**Interfaces:**
- Consumes: tout `@webgames/engine`.
- Produces (`@webgames/sdk`) : ré-export de `@webgames/engine` + `export { z } from 'zod'` +
  ```ts
  export interface Pile<C> { draw: C[]; discard: C[] }
  export function deal<C>(cards: readonly C[], players: readonly PlayerId[], count: number): { hands: Record<PlayerId, C[]>; rest: C[] };
  export function drawCards<C>(pile: Pile<C>, n: number, random: Random, keepOnDiscard?: number): C[];
  // pioche vide → remélange discard sauf les `keepOnDiscard` dernières (défaut 1) ; renvoie moins de n si tout est vide ; mute pile
  export function assignTeams(players: readonly PlayerId[], teamCount: number, random: Random): PlayerId[][];
  // équilibrées à ±1 près, ordre aléatoire
  ```

- [ ] **Step 1: Tests** : `deal` 3 joueurs × 7 sur 108 → mains de 7, `rest` 87, aucune carte perdue ni dupliquée ; `drawCards` pioche vide + discard `[a,b,c]` → remélange `[a,b]`, garde `c` en discard ; tout vide → `[]` ; `assignTeams` 5 joueurs/2 équipes → tailles {2,3}, union = joueurs.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implémenter. **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `feat(sdk): ré-exports moteur, toolkit deck et équipes`

---

### Task 6: Harnais de test + morpion de référence

**Files:** Create `packages/sdk/src/testing.ts`, `packages/sdk/test/fixtures/tictactoe/{manifest.json,src/rules.ts,src/rules.test.ts,ui/index.html,ui/main.ts}`

**Interfaces:**
- Produces (`@webgames/sdk/testing`) :
  ```ts
  export interface TestMatch<S, V> {
    readonly match: MatchState<S>; readonly state: S; readonly active: PlayerId[]; readonly result?: GameResult;
    act(player: PlayerId, name: string, payload?: unknown): void;          // lève si !ok, avec code + message
    tryAct(player: PlayerId, name: string, payload?: unknown): ApplyResult<S>; // n'avance pas si !ok
    view(player: PlayerId): PlayerView<V>;
    log: LoggedAction[];
  }
  export function createTestMatch<S, V>(def: GameDefinition<S, V>, opts: { players: number; seed?: string }): TestMatch<S, V>; // seed défaut 'test'
  ```
  Tout passe par `deterministic()`.
- Morpion : état `{ cells: (PlayerId|null)[9] }`, action `place { cell: 0..8 }`, `legalActions` = cases vides, fin victoire/nul (`winners: []`). Manifeste `id: "tictactoe"`, `engineApi: "^1.0.0"`, `players {2,2}`, `entry.rules: "server/rules.js"`, `entry.ui: "client/index.html"`. UI = placeholder HTML (vraie UI en plan 3).

- [ ] **Step 1:** Tests `rules.test.ts` via harnais : victoire en ligne pour `'0'` → `result.winners ['0']` ; case occupée → `tryAct` `INVALID_MOVE` ; nul → `winners []` ; `log` contient les actions jouées.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implémenter `testing.ts` puis le morpion. **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `feat(sdk): harnais createTestMatch et morpion de référence`

---

### Task 7: Simulation + rejeu enrichi (bibliothèque)

**Files:** Create `packages/sdk/src/simulate.ts`, Test `packages/sdk/test/simulate.test.ts`

**Interfaces:**
- Produces (`@webgames/sdk/simulate`) :
  ```ts
  export interface GameRecord { plugin: { id: string; version: string }; seed: string; players: PlayerId[];
    actions: LoggedAction[]; result: GameResult; source: 'human' | 'simulated' }
  export type Bot = (args: { state: unknown; view: unknown; player: PlayerId; legal: ActionIntent[]; random: Random }) => ActionIntent;
  export const randomBot: Bot;
  export class SimulationError extends Error { code: 'NO_LEGAL_ACTIONS_FN' | 'STALLED' | 'MAX_STEPS' | 'ILLEGAL_BOT_ACTION'; seed: string }
  export function* simulate(def: GameDefinition<unknown, unknown>, opts: { plugin: { id: string; version: string };
    games: number; players: number; seed: string; bot?: Bot; maxSteps?: number /* défaut 10_000 */ }): Generator<GameRecord>;
  export interface ReplayStep { seq: number; player: PlayerId; action: ActionIntent; state: unknown;
    views: Record<PlayerId, unknown>; legalActions: Record<PlayerId, ActionIntent[]> }  // pris AVANT l'action
  export function* replaySteps(def: GameDefinition<unknown, unknown>, record: GameRecord): Generator<ReplayStep>;
  ```
  Graine de la partie i = `${seed}:${i}` ; RNG des bots séparé, graine `${seed}:${i}:bots`. Plusieurs joueurs actifs → chacun joue à tour (ordre des sièges) tant qu'il est actif.

- [ ] **Step 1: Tests** (morpion)
  - 1 000 parties → toutes ont un `result` ; chaque `replay(record)` donne `result` identique (déterminisme, exigence spec).
  - même `seed` deux fois → records identiques.
  - toute action d'un record ∈ `legalActions` à ce pas (via `replaySteps`).
  - jeu sans `legalActions` → `NO_LEGAL_ACTIONS_FN` ; jeu qui renvoie `[]` sans fin → `STALLED` ; jeu infini avec `maxSteps: 50` → `MAX_STEPS`.
  - bot qui renvoie une action illégale → `ILLEGAL_BOT_ACTION`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implémenter (sous `deterministic()`). **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `feat(sdk): simulate, randomBot et replaySteps`

---

### Task 8: Schéma du manifeste

**Files:** Create `packages/sdk/src/manifest.ts`, Test `packages/sdk/test/manifest.test.ts`

**Interfaces:**
- Produces (`@webgames/sdk/manifest`, réutilisé par le serveur en plan 2) :
  ```ts
  export const manifestSchema: z.ZodType<Manifest>;
  export type Manifest = { id: string; name: string; version: string; engineApi: string;
    players: { min: number; max: number }; durationMinutes: number; description: string; tags: string[];
    entry: { rules: string; ui: string }; thumbnail: string };
  export function parseManifest(json: unknown): { ok: true; manifest: Manifest } | { ok: false; errors: string[] };
  export function isEngineCompatible(range: string, engineVersion?: string /* défaut ENGINE_API_VERSION */): boolean;
  ```
  Contraintes : `id` regex des Global Constraints ; `version` semver ; `1 ≤ min ≤ max ≤ 100` ; chemins relatifs sans `..`, sans `/` initial ni `\` ; `entry.rules` finit par `.js`, `entry.ui` par `.html`. Compatibilité via le paquet `semver`.

- [ ] **Step 1: Tests** : manifeste du morpion valide ; `id: "Uno!"` refusé ; `min > max` refusé ; `entry.rules: "../x.js"` refusé ; `isEngineCompatible('^1.0.0')` vrai, `('^2.0.0')` faux.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implémenter. **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `feat(sdk): schéma et validation du manifeste`

---

### Task 9: CLI `webgames pack`

**Files:** Create `packages/sdk/src/cli/index.ts`, `src/cli/pack.ts`, Test `packages/sdk/test/pack.test.ts`; Modify `packages/sdk/package.json` (`"bin": {"webgames": "./dist/cli/index.js"}`)

**Interfaces:**
- Consumes: Task 8.
- Produces:
  ```ts
  export async function pack(pluginDir: string, opts?: { outDir?: string; skipChecks?: boolean }): Promise<{ zipPath: string; manifest: Manifest }>;
  ```
  Convention d'un dossier plugin : `manifest.json`, `src/rules.ts` (export default `defineGame(...)`), `ui/index.html` + `ui/main.ts(x)`, `thumbnail.*`. Étapes : valider manifeste → (sauf `skipChecks`) `tsc --noEmit` + `vitest run` dans le dossier → esbuild `src/rules.ts` en **un seul** fichier ESM `platform: 'neutral'`, sans import externe restant → esbuild `ui/main.*` + copie `index.html` → `dist/` → zip (yazl) `<outDir défaut pluginDir/out>/<id>-<version>.zip`. CLI : `webgames pack [dir]`, code de sortie 1 + erreurs lisibles si échec.

- [ ] **Step 1: Tests** (`skipChecks: true`, morpion) : zip créé ; il contient exactement `manifest.json`, `server/rules.js`, `client/index.html`, `client/main.js`, `thumbnail.*` ; `server/rules.js` importé dynamiquement depuis un dossier temp donne un `default` avec `setup`/`actions` ; il ne contient aucun `import` restant ; manifeste invalide → rejet avec message.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implémenter. **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `feat(sdk): CLI webgames pack`

---

### Task 10: CLI `simulate`, `replay`, `create-game`

**Files:** Create `packages/sdk/src/cli/simulate.ts`, `src/cli/replay.ts`, `src/cli/create-game.ts`, `packages/sdk/template/**`, Test `packages/sdk/test/cli.test.ts`

**Interfaces:**
- Consumes: Tasks 7, 9.
- Produces commandes :
  - `webgames simulate <pluginDir|dist> --games N --players P [--seed s] [--out file.jsonl]` → une ligne `GameRecord` par partie (stdout par défaut). (Entrée `.zip` ajoutée au plan 2 avec le lecteur zip du serveur.)
  - `webgames replay <pluginDir> <records.jsonl> [--out file.jsonl]` → une ligne `ReplayStep` par pas.
  - `webgames create-game <id> [--dir plugins-src]` → copie `template/`, remplace `__ID__`/`__NAME__`, refuse un `id` invalide ou un dossier existant.
  Les fonctions exportées (`runSimulate`, `runReplay`, `createGame`) prennent des arguments typés ; `index.ts` ne fait que parser `process.argv` (`node:util` `parseArgs`).
- Template = morpion réduit (1 action, 1 test, UI placeholder) avec `package.json` dépendant de `@webgames/sdk: workspace:*`.

- [ ] **Step 1: Tests** : `runSimulate` morpion 20 parties → 20 lignes JSON valides avec `source: 'simulated'` ; `runReplay` sur ces lignes → nombre de pas = somme des actions ; `createGame('mon-jeu')` dans un temp → `manifest.json` avec `id: "mon-jeu"`, puis `pack(…, {skipChecks:true})` réussit ; `createGame('Mon Jeu')` rejeté.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implémenter. **Step 4:** Run → PASS.
- [ ] **Step 5:** Vérification globale : `pnpm typecheck && pnpm lint && pnpm test` → PASS ; `pnpm --filter @webgames/sdk exec webgames create-game demo --dir <tmp>` fonctionne.
- [ ] **Step 6: Commit** `feat(sdk): CLI simulate, replay et create-game`
