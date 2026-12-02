# Plan 2 — Serveur : Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un serveur Node autoritaire qui installe des plugins `.zip` validés, exécute leurs règles dans un bac à sable isolé, gère des salons multijoueurs persistés en SQLite, parle aux navigateurs en HTTP + WebSocket, et exporte les parties terminées en JSONL.

**Architecture:** Nouveau package `@webgames/server` (dépend de `@webgames/engine` et `@webgames/sdk`). Les règles d'un plugin ne tournent jamais dans le processus principal : un processus enfant par plugin-version, lancé avec le modèle de permissions de Node, exécute `createMatch/applyAction/viewFor` du moteur sur le `rules.js` du plugin, via IPC JSON. Le serveur ne fait que transporter, persister et filtrer. La lecture validée des zips vit dans le SDK (`@webgames/sdk/plugin-zip`) pour être partagée par l'installeur et la CLI.

**Tech Stack:** Node 24 (`node:http`, `node:sqlite`, `node:child_process`, `node:crypto`), `ws`, `zod`, `yauzl`, esbuild (bundle du runner), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-02-webgames-design.md`

**Suite :** Plan 3 = client SDK `connect()` + site (catalogue, lobby, hôte iframe, admin) + thème. Plan 4 = plugins Uno & Codenames + Docker + guide « créer un jeu ».

## Global Constraints

- Le code d'un plugin ne s'exécute **jamais** dans le processus principal du serveur.
- Le serveur fait foi ; un client ne reçoit **que** `PlayerView` de son siège, jamais `MatchState`.
- Toute entrée réseau est validée par un schéma zod ; tailles et débits bornés.
- Jetons de session : 32 octets aléatoires (`crypto.randomBytes`), base64url ; seul leur SHA-256 est stocké.
- Codes de salon : 8 caractères tirés par `crypto.randomInt` dans l'alphabet `ABCDEFGHJKMNPQRSTUVWXYZ23456789`.
- Requêtes SQL paramétrées uniquement.
- Versions de plugin **archivées, jamais supprimées** ; une partie reste sur sa version épinglée.
- Purge : uniquement les parties non terminées inactives depuis plus de `PURGE_AFTER_DAYS` (défaut 7) ; les parties terminées sont conservées.
- Limites (constantes exportées de `packages/server/src/limits.ts`) : zip ≤ 10 Mo, décompressé ≤ 50 Mo, ≤ 200 entrées ; message WS ≤ 16 Ko ; 20 messages/s par connexion (rafale 40) ; corps HTTP JSON ≤ 16 Ko ; timeout d'appel sandbox 2 000 ms ; mémoire sandbox 128 Mo.
- `ADMIN_TOKEN` obligatoire, ≥ 32 caractères, comparé en temps constant ; sinon le serveur refuse de démarrer.
- Protocole WS versionné : champ `v: 1` dans chaque message.
- Engine pur inchangé (aucun import `node:*`) ; `packages/` n'importe pas `plugins-src/`.
- TS strict, `noUncheckedIndexedAccess`, ESM, specifiers `.js`, `corepack pnpm`.
- Commits atomiques conventionnels terminés par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Zip malveillant (zip-slip `../`, chemin absolu, lien symbolique, entrée en double, zip-bomb, extension interdite) → refusé avant toute écriture sur disque (Task 2).
2. Règles qui bouclent, explosent la mémoire, tentent `fs.writeFile`, `import('node:net')`, `fetch`, `Math.random` ou `Function('...')` → appel en erreur propre, processus tué/relancé, serveur vivant (Task 3).
3. Deux actions concurrentes sur le même salon → traitées en série, `seq` strictement croissant, aucune perdue (Task 6).
4. Client qui envoie un message mal formé, trop gros, trop fréquent ou avec un jeton d'un autre salon → erreur typée ou fermeture, jamais d'exception non gérée ni de fuite de vue (Task 8).
5. Redémarrage du serveur au milieu d'une partie → reconnexion par jeton, même vue, la partie continue (Task 11).

---

## File Structure

```
packages/sdk/src/plugin-zip.ts          lecture validée d'un zip de plugin (partagée)
packages/sdk/src/manifest.ts            + export isSafeRelativePath
packages/sdk/src/cli/load-plugin.ts     + entrée .zip
packages/server/
  package.json · tsconfig.json · tsconfig.test.json
  scripts/build-runner.mjs              bundle esbuild du runner → dist/sandbox-runner.mjs
  src/limits.ts                         constantes de limites
  src/config.ts                         lecture/validation des variables d'env
  src/store/types.ts                    RoomStore + enregistrements
  src/store/memory.ts · src/store/sqlite.ts
  src/sandbox/runner.ts                 code exécuté DANS le processus enfant
  src/sandbox/block-imports.mjs         hook de chargement : refuse tout import
  src/sandbox/sandbox.ts                RulesSandbox (fork, IPC, timeout, relance)
  src/plugins/installer.ts · src/plugins/registry.ts
  src/rooms/rooms.ts                    RoomService
  src/rooms/codes.ts                    codes de salon + jetons
  src/http/server.ts · src/http/routes.ts
  src/ws/protocol.ts · src/ws/transport.ts
  src/export.ts                         export JSONL
  src/main.ts · src/cli.ts              démarrage + bin `webgames-server`
  test/**                               + test/fixtures/secret/ (jeu à info cachée)
```

---

### Task 1: Lecteur de zip de plugin validé (SDK)

**Files:** Create `packages/sdk/src/plugin-zip.ts`, Test `packages/sdk/test/plugin-zip.test.ts`; Modify `packages/sdk/src/manifest.ts` (export `isSafeRelativePath`), `packages/sdk/package.json` (export `./plugin-zip`, `yauzl` → dependencies), `packages/sdk/src/cli/load-plugin.ts` (accepte un `.zip`)

**Interfaces:**
- Produces:
  ```ts
  // manifest.ts
  export function isSafeRelativePath(p: string): boolean;   // même règle que safePath, sans contrainte d'extension
  // plugin-zip.ts
  export const ZIP_LIMITS = { maxZipBytes: 10 * 1024 ** 2, maxTotalBytes: 50 * 1024 ** 2, maxEntries: 200 } as const;
  export const ALLOWED_EXTENSIONS = ['.json', '.js', '.html', '.css', '.svg', '.png', '.webp', '.jpg', '.woff2', '.txt'] as const;
  export class PluginZipError extends Error { errors: string[] }
  export interface PluginZip { manifest: Manifest; files: Map<string, Buffer>; sha256: string }
  export async function readPluginZip(zip: Buffer, limits?: Partial<typeof ZIP_LIMITS>): Promise<PluginZip>;
  export function writePluginFiles(files: Map<string, Buffer>, destDir: string): void; // crée les sous-dossiers ; refuse un chemin non sûr
  ```
  Règles de `readPluginZip` : taille du zip ; nombre d'entrées ; somme des tailles **réellement décompressées** comptée en flux (pas la taille déclarée) ; chaque nom passe `isSafeRelativePath` ; les dossiers (nom finissant par `/`) sont ignorés ; liens symboliques refusés (attributs externes Unix `S_IFLNK`) ; doublons refusés ; extension ∈ `ALLOWED_EXTENSIONS` ; `manifest.json` présent et valide (`parseManifest`) ; `manifest.entry.rules`, `entry.ui` et `thumbnail` présents dans le zip. Toutes les erreurs sont collectées dans `PluginZipError.errors`.
- `loadPlugin(dir)` accepte aussi un chemin `.zip` : `readPluginZip` → `writePluginFiles` dans un dossier temporaire → chargement comme un dossier packagé. Donc `webgames simulate|replay <x.zip>` marchent.

- [ ] **Step 1: Tests** (zips construits en mémoire avec `yazl` dans le test) :
  - le zip produit par `pack` sur le morpion est accepté ; `files` contient les 5 entrées ; `sha256` = SHA-256 hex du buffer.
  - refus avec message : `../evil.js`, `/abs.js`, `a\\b.js`, entrée symlink, deux fois `manifest.json`, `x.exe`, sans `manifest.json`, manifeste invalide, `entry.rules` absent du zip.
  - zip-bomb : une entrée de 60 Mo de zéros (compressée < 1 Mo) → refus `maxTotalBytes` sans tout décompresser (vérifier que la lecture s'arrête : la promesse se résout en < 2 s).
  - `maxEntries: 3` avec 5 entrées → refus.
  - `writePluginFiles` refuse `../x` ; crée `client/assets/a.png`.
  - `runSimulate` sur le `.zip` du morpion → lignes JSONL valides.
- [ ] **Step 2:** Run `corepack pnpm vitest run packages/sdk/test/plugin-zip.test.ts` → FAIL.
- [ ] **Step 3:** Implémenter (yauzl `fromBuffer`, `lazyEntries`, compter les octets dans le stream de chaque entrée et `destroy` au dépassement).
- [ ] **Step 4:** Run → PASS ; suite complète, typecheck, lint → PASS.
- [ ] **Step 5: Commit** `feat(sdk): lecture validée des zips de plugin`

---

### Task 2: Package serveur, limites, configuration

**Files:** Create `packages/server/{package.json,tsconfig.json,tsconfig.test.json}`, `src/limits.ts`, `src/config.ts`, Test `test/config.test.ts`; Modify root `tsconfig.json` (référence), `vitest.config.ts` si besoin

**Interfaces:**
- Produces:
  ```ts
  // limits.ts — valeurs des Global Constraints
  export const LIMITS = { wsMaxPayload: 16 * 1024, wsRatePerSec: 20, wsBurst: 40, httpJsonMax: 16 * 1024,
    sandboxCallMs: 2000, sandboxMemoryMb: 128, adminFailuresPerMin: 5 } as const;
  // config.ts
  export interface ServerConfig { port: number; host: string; dataDir: string; adminToken: string;
    allowedOrigins: string[]; purgeAfterDays: number }
  export function loadConfig(env: Record<string, string | undefined>): ServerConfig; // lève ConfigError
  export class ConfigError extends Error {}
  ```
  Variables : `PORT` (défaut 3000), `HOST` (défaut `0.0.0.0`), `DATA_DIR` (défaut `./data`, résolu en absolu), `ADMIN_TOKEN` (obligatoire, ≥ 32 car.), `ALLOWED_ORIGINS` (liste séparée par virgules, obligatoire, chaque entrée une origine `http(s)://hôte[:port]`), `PURGE_AFTER_DAYS` (défaut 7, entier ≥ 1).
- package.json : `name @webgames/server`, exports conditionnels `{source, types, default}` comme engine/sdk, `bin: { "webgames-server": "./dist/cli.js" }`, deps `@webgames/engine`, `@webgames/sdk` (workspace), `ws`, `zod`, `yauzl` ; dev `@types/ws`, `@types/node`. tsconfig avec `types: ["node"]`.

- [ ] **Step 1: Tests** : config valide → valeurs attendues et `dataDir` absolu ; `ADMIN_TOKEN` absent ou < 32 → `ConfigError` ; `PORT=abc` → `ConfigError` ; `ALLOWED_ORIGINS` avec `javascript:x` → `ConfigError`.
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter (zod). **Step 4:** PASS + typecheck + lint (le nouveau package est inclus dans `tsc -b` et les tests).
- [ ] **Step 5: Commit** `feat(server): package serveur, limites et configuration`

---

### Task 3: Bac à sable des règles

**Files:** Create `packages/server/src/sandbox/{runner.ts,block-imports.mjs,sandbox.ts}`, `packages/server/scripts/build-runner.mjs`, `packages/server/test/sandbox.test.ts`, `packages/server/test/global-setup.ts`, fixtures `packages/server/test/fixtures/evil/*` (plugins packagés construits dans le test)

**Interfaces:**
- Consumes: engine `createMatch`, `applyAction`, `viewFor`, `deterministic`.
- Produces:
  ```ts
  export type SandboxErrorCode = 'TIMEOUT' | 'CRASHED' | 'LOAD_FAILED' | 'GAME_ERROR';
  export class SandboxError extends Error { code: SandboxErrorCode }
  export interface RulesSandbox {
    createMatch(playerCount: number, seed: string): Promise<MatchState<unknown>>;
    applyAction(match: MatchState<unknown>, player: PlayerId, intent: ActionIntent): Promise<ApplyResult<unknown>>;
    viewsFor(match: MatchState<unknown>, players: PlayerId[]): Promise<Record<PlayerId, PlayerView<unknown>>>;
    legalActions(match: MatchState<unknown>, player: PlayerId): Promise<ActionIntent[] | null>; // null si le jeu n'en fournit pas
    dispose(): Promise<void>;
  }
  export function createSandbox(opts: { rulesPath: string; runnerPath: string; callTimeoutMs?: number; memoryMb?: number }): RulesSandbox;
  export function defaultRunnerPath(): string; // dist/sandbox-runner.mjs à côté du module compilé
  ```
- Processus enfant : `child_process.fork(runnerPath, [rulesPath], { execArgv: ['--permission', `--allow-fs-read=${runnerPath}`, `--allow-fs-read=${rulesPath}`, '--disallow-code-generation-from-strings', `--max-old-space-size=${memoryMb}`, '--import', blockImportsPath], serialization: 'json', stdio: ['ignore','ignore','pipe','ipc'] })`. Pas de `--allow-fs-write`, `--allow-child-process`, `--allow-worker`, `--allow-addons`.
- `runner.ts` (bundlé en un fichier par `build-runner.mjs`, moteur inclus) : capture `process.send`/`process.on`, puis **avant** d'importer les règles neutralise `fetch`, `WebSocket`, `XMLHttpRequest`, `crypto.getRandomValues`, `crypto.randomUUID`, `performance.now`, `process.binding`, `process.dlopen`, `process.env` (remplacés par des fonctions qui lèvent). `block-imports.mjs` enregistre (`module.register`) un hook `resolve` qui refuse tout spécificateur sauf le fichier de règles lui-même (donc ni `node:*`, ni paquet, ni `import()` dynamique). Chaque requête IPC `{ id, op, args }` est exécutée sous `deterministic()` ; réponse `{ id, ok: true, value }` ou `{ id, ok: false, code: 'GAME_ERROR', message }`.
- Côté parent : une requête à la fois par sandbox (file FIFO) ; timeout → `SIGKILL`, rejet `TIMEOUT`, relance paresseuse au prochain appel ; sortie inattendue → `CRASHED` pour l'appel en cours ; échec de chargement → `LOAD_FAILED`. ponytail: un processus par plugin-version, pool si beaucoup de jeux ; isolated-vm si le modèle de permissions de Node doit couvrir le réseau.
- Build : `scripts/build-runner.mjs <outFile>` (esbuild `bundle`, `platform: 'node'`, `format: 'esm'`, `conditions: ['source']`) ; script server `build` = `tsc -b && node scripts/build-runner.mjs dist/sandbox-runner.mjs` ; `test/global-setup.ts` (Vitest `globalSetup`, déclaré dans `vitest.config.ts`) bundle vers `packages/server/.cache/sandbox-runner.mjs` (gitignoré) et expose ce chemin aux tests via `provide`.

- [ ] **Step 1: Tests** (règles écrites en fichiers `.mjs` temporaires sans import, ou zip `pack` du morpion) :
  - morpion : `createMatch(2,'s')` → `players ['0','1']` ; `applyAction` légal → ok ; `viewsFor` → une vue par siège ; `legalActions` → 9 coups.
  - boucle infinie dans `apply` → `TIMEOUT` en ~2 s ; l'appel suivant (sandbox relancé) réussit.
  - allocation massive → `CRASHED` (ou `TIMEOUT`) ; serveur vivant ; appel suivant OK.
  - règles qui font `import('node:fs')`, `import('node:net')`, `fetch('http://x')`, `Function('return 1')()`, `Math.random()` dans `apply` → `GAME_ERROR` (ou `LOAD_FAILED` au chargement), jamais de succès.
  - règles qui tentent d'écrire un fichier via `process.binding` / `globalThis.process` → erreur.
  - fichier de règles invalide (syntaxe) → `LOAD_FAILED`.
  - `dispose()` tue le processus.
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** PASS ; suite, typecheck, lint.
- [ ] **Step 5: Commit** `feat(server): bac à sable des règles en processus isolé`

---

### Task 4: Stockage (interface, mémoire, SQLite)

**Files:** Create `packages/server/src/store/{types.ts,memory.ts,sqlite.ts}`, Test `packages/server/test/store.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type RoomStatus = 'lobby' | 'playing' | 'finished';
  export interface RoomRecord { code: string; pluginId: string; pluginVersion: string; status: RoomStatus;
    seed: string; match: MatchState<unknown> | null; result: GameResult | null; source: 'human' | 'simulated';
    createdAt: number; updatedAt: number }
  export interface PlayerRecord { roomCode: string; seat: PlayerId; name: string; tokenHash: string; isHost: boolean }
  export type PluginStatus = 'active' | 'disabled';
  export interface PluginRecord { id: string; version: string; manifest: Manifest; sha256: string; status: PluginStatus; installedAt: number }
  export interface RoomStore {
    // salons
    createRoom(room: RoomRecord): void;
    getRoom(code: string): RoomRecord | undefined;
    updateRoom(code: string, patch: Partial<Pick<RoomRecord, 'status' | 'match' | 'result' | 'updatedAt'>>): void;
    addPlayer(p: PlayerRecord): void;
    getPlayers(code: string): PlayerRecord[];
    findByTokenHash(tokenHash: string): { room: RoomRecord; player: PlayerRecord } | undefined;
    /** Atomique : ajoute l'action (seq = match.seq) ET enregistre match/status/result/updatedAt. */
    commitAction(code: string, action: LoggedAction, match: MatchState<unknown>, status: RoomStatus, result: GameResult | null, now: number): void;
    getActions(code: string): LoggedAction[];
    listFinished(pluginId?: string): RoomRecord[];
    purgeAbandoned(olderThan: number): number;   // supprime salons non 'finished' avec updatedAt < olderThan (+ joueurs, actions)
    // plugins
    addPlugin(p: PluginRecord): void;            // id+version unique
    getPlugin(id: string, version: string): PluginRecord | undefined;
    listPlugins(): PluginRecord[];
    setPluginStatus(id: string, version: string, status: PluginStatus): void;
    close(): void;
  }
  export function createMemoryStore(): RoomStore;
  export function createSqliteStore(file: string): RoomStore;   // node:sqlite DatabaseSync, WAL, foreign_keys ON
  ```
  Schéma SQLite (créé si absent, `PRAGMA user_version = 1`) : `plugins(id, version, manifest TEXT, sha256, status, installed_at, PRIMARY KEY(id, version))` ; `rooms(code PRIMARY KEY, plugin_id, plugin_version, status, seed, match TEXT, result TEXT, source, created_at, updated_at)` ; `players(room_code REFERENCES rooms ON DELETE CASCADE, seat, name, token_hash UNIQUE, is_host, PRIMARY KEY(room_code, seat))` ; `actions(room_code REFERENCES rooms ON DELETE CASCADE, seq, player, name, payload TEXT, PRIMARY KEY(room_code, seq))`. JSON sérialisé avec `JSON.stringify`.

- [ ] **Step 1: Tests** — une même suite paramétrée exécutée sur `createMemoryStore()` et `createSqliteStore(<tmp>/t.db)` :
  - aller-retour salon/joueurs/plugin ; `findByTokenHash` ; `addPlugin` en double → erreur.
  - `commitAction` puis `getActions` dans l'ordre ; seq en double → erreur et **rien** n'est modifié (atomicité : `match` inchangé).
  - `purgeAbandoned` supprime un salon `playing` ancien, garde un `finished` ancien et un `playing` récent ; joueurs/actions supprimés en cascade.
  - SQLite : fermer puis rouvrir le fichier → données présentes.
  - injection : un nom de joueur `'); DROP TABLE rooms;--` est stocké tel quel.
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** PASS ; suite, typecheck, lint.
- [ ] **Step 5: Commit** `feat(server): stockage RoomStore mémoire et SQLite`

---

### Task 5: Installeur et registre de plugins

**Files:** Create `packages/server/src/plugins/{installer.ts,registry.ts}`, Test `packages/server/test/plugins.test.ts`

**Interfaces:**
- Consumes: Task 1 `readPluginZip`, `writePluginFiles`, sdk `isEngineCompatible`; Task 3 `createSandbox`; Task 4 `RoomStore`.
- Produces:
  ```ts
  export class InstallError extends Error { code: 'INVALID_ZIP' | 'INCOMPATIBLE_ENGINE' | 'ALREADY_INSTALLED' | 'RULES_FAILED'; errors: string[] }
  export interface PluginRegistry {
    install(zip: Buffer): Promise<PluginRecord>;      // idempotent si même id+version ET même sha256
    list(): PluginRecord[];                            // toutes versions
    catalog(): Manifest[];                             // dernière version active (semver max) de chaque id
    latest(id: string): PluginRecord | undefined;
    get(id: string, version: string): PluginRecord | undefined;
    pluginDir(id: string, version: string): string;    // <dataDir>/plugins/<id>/<version>
    sandbox(id: string, version: string): RulesSandbox; // un par id+version, créé paresseusement, mis en cache
    setStatus(id: string, version: string, status: PluginStatus): void;
    dispose(): Promise<void>;
  }
  export function createRegistry(opts: { dataDir: string; store: RoomStore; runnerPath: string }): PluginRegistry;
  ```
  `install` : `readPluginZip` (→ `INVALID_ZIP`) ; `isEngineCompatible(manifest.engineApi)` (→ `INCOMPATIBLE_ENGINE`) ; refuser `engineApi` vide ou `*` (`INCOMPATIBLE_ENGINE`, message « une plage explicite est requise ») ; même id+version déjà présent : même sha256 → renvoie l'existant, sinon `ALREADY_INSTALLED` ; écrire dans `<dataDir>/plugins/.staging-<random>` puis test de chargement dans un sandbox temporaire (`createMatch(players.min, 'install-check')` + `viewsFor`) (→ `RULES_FAILED`, staging supprimé) ; `rename` atomique vers `<dataDir>/plugins/<id>/<version>` ; `store.addPlugin(status 'active')`. Désactiver = `setStatus('disabled')` : exclu de `catalog()`, les fichiers restent (archivés).

- [ ] **Step 1: Tests** (zip du morpion via `pack(..., {skipChecks:true})`, variantes construites avec `yazl`) :
  - install → `catalog()` contient `tictactoe` ; fichiers présents sous `plugins/tictactoe/1.0.0/` ; `store.listPlugins()` a la ligne.
  - réinstaller le même zip → même enregistrement, pas d'erreur ; même version, contenu différent → `ALREADY_INSTALLED`.
  - v1.0.0 puis v1.1.0 → `catalog()` donne 1.1.0, `get('tictactoe','1.0.0')` existe toujours.
  - `engineApi: "^2.0.0"` → `INCOMPATIBLE_ENGINE` ; `engineApi: "*"` → `INCOMPATIBLE_ENGINE`.
  - règles dont `setup` lève → `RULES_FAILED`, aucun dossier `plugins/<id>` ni `.staging-*` restant.
  - zip-slip → `INVALID_ZIP`, rien écrit.
  - désactiver 1.1.0 → `catalog()` redonne 1.0.0.
  - nouveau registre sur le même `dataDir`+store → `catalog()` identique (rechargement).
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** PASS ; suite, typecheck, lint.
- [ ] **Step 5: Commit** `feat(server): installeur et registre de plugins versionnés`

---

### Task 6: Service de salons

**Files:** Create `packages/server/src/rooms/{codes.ts,rooms.ts}`, `packages/server/test/fixtures/secret/{manifest.json,src/rules.ts}`, Test `packages/server/test/rooms.test.ts`

**Interfaces:**
- Consumes: Task 4 store, Task 5 registry.
- Produces:
  ```ts
  // codes.ts
  export function newRoomCode(): string;            // 8 car., alphabet des Global Constraints, crypto.randomInt
  export function newToken(): string;               // 32 octets base64url
  export function hashToken(token: string): string; // sha256 hex
  // rooms.ts
  export type RoomErrorCode = 'NO_SUCH_PLUGIN' | 'NO_SUCH_ROOM' | 'ROOM_FULL' | 'ALREADY_STARTED' | 'NOT_HOST'
    | 'NOT_ENOUGH_PLAYERS' | 'BAD_TOKEN' | 'NOT_STARTED' | 'ACTION_REJECTED' | 'RULES_UNAVAILABLE' | 'INVALID_NAME';
  export class RoomError extends Error { code: RoomErrorCode; detail?: { code: ActionErrorCode; message: string } }
  export interface LobbyInfo { code: string; plugin: { id: string; version: string; name: string };
    status: RoomStatus; players: { seat: PlayerId; name: string; isHost: boolean }[]; min: number; max: number }
  export type RoomEvent =
    | { type: 'lobby'; lobby: LobbyInfo }
    | { type: 'views'; views: Record<PlayerId, PlayerView<unknown>> };   // une vue par siège ; le transport n'envoie à chacun que la sienne
  export interface RoomService {
    create(pluginId: string, hostName: string): Promise<{ code: string; token: string; seat: PlayerId }>;
    join(code: string, name: string): Promise<{ token: string; seat: PlayerId }>;
    authenticate(token: string): { code: string; seat: PlayerId } ;   // lève BAD_TOKEN
    lobby(code: string): LobbyInfo;
    start(token: string): Promise<void>;           // hôte seulement, min joueurs atteint
    act(token: string, intent: ActionIntent): Promise<void>;
    viewFor(token: string): Promise<PlayerView<unknown> | null>; // null si partie pas commencée
    subscribe(code: string, listener: (e: RoomEvent) => void): () => void;
  }
  export function createRoomService(opts: { store: RoomStore; registry: PluginRegistry; now?: () => number }): RoomService;
  ```
  Règles : `create` épingle `registry.latest(id)` (actif) ; pseudo 1–24 caractères après rognage des espaces, sans caractère de contrôle (sinon `INVALID_NAME`) ; sièges attribués dans l'ordre d'arrivée `"0"`, `"1"`… ; `join` refusé si `status !== 'lobby'` ou plein ; `start` : `seed = newToken()`, `sandbox.createMatch(nbJoueurs, seed)`, statut `playing`, émet `views` ; `act` : **file d'attente par salon** (promesses chaînées) ; `sandbox.applyAction` ; refus moteur → `ACTION_REJECTED` avec `detail` ; succès → `store.commitAction(...)` (statut `finished` + `result` si `match.result`) puis émet `views` (calculées par `sandbox.viewsFor` sur tous les sièges) ; erreur sandbox → `RULES_UNAVAILABLE` et l'état n'est **pas** modifié. Les vues ne sont jamais tirées de `match.game` côté service.
- Fixture `secret` (jeu à information cachée, 2 joueurs) : chaque joueur reçoit un nombre secret ; action `guess { n }` ; `playerView` ne montre que son propre secret ; fin quand quelqu'un devine le secret adverse. Packagée en zip dans les tests via `pack`.

- [ ] **Step 1: Tests** (store mémoire, registre réel avec morpion + secret installés) :
  - create → code de 8 caractères dans l'alphabet ; jeton ≠ code ; `store` ne contient que le hash.
  - join ×1 → siège `'1'` ; troisième join sur morpion → `ROOM_FULL` ; join après start → `ALREADY_STARTED`.
  - start par non-hôte → `NOT_HOST` ; start à 1 joueur → `NOT_ENOUGH_PLAYERS`.
  - partie complète de morpion via `act` → statut `finished`, `result` stocké, `getActions` = coups joués.
  - coup illégal → `ACTION_REJECTED` avec `detail.code === 'INVALID_MOVE'`, `seq` inchangé.
  - **concurrence** : 2 `act` lancés sans `await` entre eux par le joueur actif puis l'autre → seq 1 puis 2, aucun perdu.
  - **info cachée** : jeu `secret`, les `views` émises pour le siège `'0'` ne contiennent pas le secret de `'1'` (vérifier en sérialisant la vue).
  - sandbox qui lève (règles piégées) → `RULES_UNAVAILABLE`, `match` en store inchangé.
  - pseudo vide / 25 caractères / avec `\u0000` → `INVALID_NAME`.
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** PASS ; suite, typecheck, lint.
- [ ] **Step 5: Commit** `feat(server): service de salons autoritaire`

---

### Task 7: API HTTP

**Files:** Create `packages/server/src/http/{server.ts,routes.ts}`, Test `packages/server/test/http.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 5, 6.
- Produces:
  ```ts
  export function createHttpServer(deps: { config: ServerConfig; registry: PluginRegistry; rooms: RoomService }): http.Server;
  ```
  Routes (JSON `application/json; charset=utf-8`, erreurs `{ error: { code, message } }`) :
  | Méthode | Chemin | Corps / réponse |
  |---|---|---|
  | GET | `/api/catalog` | `Manifest[]` (catalogue) |
  | POST | `/api/rooms` | `{ pluginId, name }` → 201 `{ code, token, seat }` |
  | POST | `/api/rooms/:code/join` | `{ name }` → 200 `{ token, seat }` |
  | GET | `/api/rooms/:code` | `LobbyInfo` |
  | GET | `/plugins/:id/:version/:path*` | fichiers du plugin **sous `client/` et la vignette uniquement** ; `isSafeRelativePath` ; type MIME par extension ; `Cache-Control: public, max-age=31536000, immutable` |
  | POST | `/api/admin/plugins` | corps = zip brut (`application/zip`, ≤ 10 Mo), `Authorization: Bearer <ADMIN_TOKEN>` → 201 `PluginRecord` |
  | GET | `/api/admin/plugins` | admin → `PluginRecord[]` |
  | PATCH | `/api/admin/plugins/:id/:version` | admin, `{ status }` → 200 |
  Codes HTTP : validation et `INVALID_NAME` 400, `NO_SUCH_*` 404, `ROOM_FULL`/`ALREADY_STARTED`/`ALREADY_INSTALLED` 409, `INCOMPATIBLE_ENGINE`/`INVALID_ZIP`/`RULES_FAILED` 422, admin absent/faux 401, trop d'échecs admin (≥ 5/min par IP) 429, corps trop gros 413, autre 404/405. Toutes les réponses : `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`. Réponses `/plugins/...` : `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; frame-ancestors 'self'` (l'UI ne parle qu'à la page hôte par postMessage). Comparaison du jeton admin avec `crypto.timingSafeEqual` sur les SHA-256. Les erreurs internes renvoient 500 générique sans pile.

- [ ] **Step 1: Tests** (serveur sur port 0, `fetch`) : catalogue ; créer/rejoindre/lobby ; nom invalide → 400 ; salon inconnu → 404 ; upload admin OK → 201 puis catalogue à jour ; mauvais jeton → 401 ; 6 mauvais jetons → 429 ; zip invalide → 422 avec `errors` ; corps 11 Mo → 413 ; `/plugins/tictactoe/1.0.0/client/index.html` → 200 + CSP ; `/plugins/tictactoe/1.0.0/server/rules.js` → 404 ; `/plugins/tictactoe/1.0.0/..%2fmanifest.json` → 404 ; JSON mal formé → 400 ; en-têtes de sécurité présents.
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter (`node:http` seul, routeur minimal par table). **Step 4:** PASS ; suite, typecheck, lint.
- [ ] **Step 5: Commit** `feat(server): API HTTP (catalogue, salons, admin, fichiers de plugin)`

---

### Task 8: Transport WebSocket

**Files:** Create `packages/server/src/ws/{protocol.ts,transport.ts}`, Test `packages/server/test/ws.test.ts`

**Interfaces:**
- Consumes: Task 6 `RoomService`, Task 7 serveur HTTP (upgrade sur `/ws`).
- Produces:
  ```ts
  // protocol.ts — schémas zod + types
  export const PROTOCOL_VERSION = 1;
  export type ClientMessage =
    | { v: 1; type: 'auth'; token: string }
    | { v: 1; type: 'start' }
    | { v: 1; type: 'action'; name: string; payload: unknown };
  export type ServerMessage =
    | { v: 1; type: 'welcome'; code: string; seat: PlayerId }
    | { v: 1; type: 'lobby'; lobby: LobbyInfo }
    | { v: 1; type: 'view'; view: PlayerView<unknown> }
    | { v: 1; type: 'error'; code: string; message: string; detail?: unknown };
  export function parseClientMessage(raw: string): ClientMessage | { error: string };
  // transport.ts
  export function attachWebSocket(server: http.Server, deps: { rooms: RoomService; config: ServerConfig }): { close(): Promise<void> };
  ```
  Règles : `ws` `WebSocketServer({ noServer: true, maxPayload: LIMITS.wsMaxPayload })` ; upgrade seulement sur `/ws` et si l'en-tête `Origin` ∈ `config.allowedOrigins` (sinon 403 et socket détruit) ; premier message obligatoirement `auth` dans les 10 s (sinon fermeture 4401) ; jeton invalide → `error BAD_TOKEN` + fermeture 4401 ; après auth : envoi `welcome`, `lobby` et, si la partie a commencé, `view` ; abonnement aux `RoomEvent` du salon : `lobby` diffusé tel quel, `views` → chaque socket ne reçoit que `views[sonSiège]` ; `start`/`action` délégués au service, `RoomError` → message `error` (la connexion reste ouverte) ; `v` ≠ 1 → `error PROTOCOL_VERSION` + fermeture 4400 ; message non JSON / non conforme → `error BAD_MESSAGE` ; seau à jetons 20/s rafale 40, dépassement → fermeture 4429 ; ping toutes les 30 s, connexion morte fermée. Plusieurs sockets pour un même siège autorisées (onglets).

- [ ] **Step 1: Tests** (vrai serveur HTTP+WS sur port 0, clients `ws`) : auth → welcome+lobby ; mauvais Origin → refus ; pas d'auth en 10 s (timer simulé via option `authTimeoutMs` injectable) → 4401 ; partie `secret` à 2 clients : chaque client ne reçoit que sa vue, jamais la chaîne du secret adverse (inspecter **tous** les messages reçus) ; action invalide → `error ACTION_REJECTED` et connexion ouverte ; message de 20 Ko → fermeture ; 100 messages en rafale → 4429 ; `v: 2` → 4400 ; jeton d'un salon A utilisé pour agir → n'agit que sur A ; reconnexion avec le même jeton → reçoit la vue courante.
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** PASS ; suite, typecheck, lint.
- [ ] **Step 5: Commit** `feat(server): transport WebSocket versionné et filtré par siège`

---

### Task 9: Démarrage, purge, arrêt propre

**Files:** Create `packages/server/src/main.ts`, `packages/server/src/cli.ts`, Test `packages/server/test/main.test.ts`

**Interfaces:**
- Consumes: tout ce qui précède.
- Produces:
  ```ts
  export interface RunningServer { url: string; close(): Promise<void> }
  export async function startServer(config: ServerConfig, opts?: { runnerPath?: string; now?: () => number }): Promise<RunningServer>;
  ```
  `startServer` : crée `dataDir` et `dataDir/plugins` ; `createSqliteStore(dataDir/webgames.db)` ; registre ; installe les zips de `dataDir/plugins/inbox/*.zip` (succès → zip supprimé, échec → renommé `<nom>.zip.rejected` + log) ; purge au démarrage puis toutes les 6 h (`purgeAbandoned(now - purgeAfterDays*86400000)`) ; HTTP + WS ; `close()` arrête timers, WS, HTTP, sandboxes, ferme la base. `cli.ts` = bin `webgames-server` : sous-commande `start` (défaut) avec `loadConfig(process.env)`, arrêt propre sur SIGINT/SIGTERM ; `export` (Task 10). Logs : une ligne JSON par événement sur stdout (`{ts, level, msg, ...}`), sans jetons ni pseudos en clair dans les logs d'erreur.

- [ ] **Step 1: Tests** : `startServer` sur un `dataDir` temporaire → `/api/catalog` répond ; zip déposé dans `inbox` avant démarrage → installé et supprimé ; zip invalide → `.rejected` ; salon `playing` vieux de 8 jours (inséré directement dans la base) → purgé au démarrage ; `finished` vieux → conservé ; `close()` libère le port (re-démarrage sur le même port réussit).
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** PASS ; suite, typecheck, lint.
- [ ] **Step 5: Commit** `feat(server): démarrage, boîte de dépôt, purge et arrêt propre`

---

### Task 10: Export JSONL des parties terminées

**Files:** Create `packages/server/src/export.ts`, Test `packages/server/test/export.test.ts`; Modify `packages/server/src/cli.ts`

**Interfaces:**
- Consumes: Task 4 `listFinished`, `getActions` ; sdk `GameRecord` (type réutilisé tel quel).
- Produces:
  ```ts
  export function* exportRecords(store: RoomStore, pluginId?: string): Generator<GameRecord>;
  export async function runExport(opts: { dataDir: string; pluginId?: string; out?: string | NodeJS.WritableStream }): Promise<number>; // renvoie le nombre de parties
  ```
  Chaque ligne = `GameRecord` `{ plugin: {id, version}, seed, players: sièges, actions, result, source }` — **aucun pseudo ni jeton**. CLI : `webgames-server export [--plugin id] [--out file]` (lit `DATA_DIR`, n'exige pas `ADMIN_TOKEN`).

- [ ] **Step 1: Tests** : 2 parties terminées + 1 en cours → 2 lignes ; filtre `--plugin` ; aucune ligne ne contient un pseudo utilisé ; chaque ligne rejouée par `runReplay` du SDK sur le dossier du plugin installé → OK (même version).
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** PASS ; suite, typecheck, lint.
- [ ] **Step 5: Commit** `feat(server): export JSONL des parties terminées`

---

### Task 11: Intégration de bout en bout

**Files:** Create `packages/server/test/e2e.test.ts`

**Interfaces:**
- Consumes: `startServer`, `pack`, clients `ws` + `fetch`.

- [ ] **Step 1: Tests** (port 0, `dataDir` temporaire, runner bundlé du globalSetup) :
  - **Partie complète** : admin uploade le zip du morpion ; A crée, B rejoint par code, A démarre ; partie jouée jusqu'à la victoire via WS ; les deux reçoivent la vue finale avec `result`.
  - **Redémarrage** : partie `secret` en cours ; `close()` ; nouveau `startServer` sur le même `dataDir` ; A et B se reconnectent avec leurs jetons → reçoivent la même vue (même `seq`) ; la partie se termine.
  - **Mise à jour pendant une partie** : partie morpion 1.0.0 en cours ; upload 1.1.0 ; la partie continue en 1.0.0 (`lobby.plugin.version`) ; un nouveau salon est en 1.1.0.
  - **Isolation** : sur toute la partie `secret`, aucun message reçu par A ne contient le secret de B.
  - **Export** : après les parties, `runExport` produit des lignes rejouables.
- [ ] **Step 2:** Run → FAIL tant que des pièces manquent, puis PASS. **Step 3:** Corriger les écarts trouvés (dans le module concerné, avec un test unitaire si c'est un bug).
- [ ] **Step 4:** Vérification globale : `corepack pnpm install --frozen-lockfile && corepack pnpm test && corepack pnpm typecheck && corepack pnpm lint` ; `corepack pnpm build` puis `ADMIN_TOKEN=<32+ car.> ALLOWED_ORIGINS=http://localhost:3000 DATA_DIR=<tmp> node packages/server/dist/cli.js` démarre et `curl localhost:3000/api/catalog` répond `[]`.
- [ ] **Step 5: Commit** `test(server): intégration de bout en bout`
