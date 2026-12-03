# Plan 4 — Deux jeux, Docker et guide « créer un jeu » : Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** La Croisée devient utilisable entre amis sur le serveur Debian de l'utilisateur. Elle reçoit deux vrais jeux :
- **Ricochet**, un jeu de cartes « défausse » (mécanique à la Uno) ;
- **Murmures**, un jeu d'indices en équipes (mécanique à la Codenames).

S'y ajoutent une image Docker prête à déployer derrière un reverse proxy et le guide `docs/creer-un-jeu.md`.

**Architecture :**
- Chaque jeu est un plugin autonome sous `plugins-src/<id>/`, structuré comme le modèle `create-game` : `src/rules.ts`, `ui/`, `manifest.json`. Il ne dépend que de `@webgames/sdk`, avec `legalActions` obligatoire et des tests de simulation et de rejeu.
- Le pont hôte ↔ iframe transmet en plus les pseudos des joueurs : le moteur ne connaît que des sièges, mais l'UI doit afficher des noms.
- L'image Docker embarque les zips des deux jeux. Le serveur les installe au démarrage s'ils manquent.

**Tech Stack :**
- TypeScript, `@webgames/sdk` (`defineGame`, `z`, `deal`, `drawCards`, `assignTeams`, `createTestMatch`, `simulate`, `replaySteps`, `connect`, `theme.css`) ;
- DOM sans framework pour les UI ;
- Docker multi-étapes (`node:24-bookworm-slim`), docker compose.

**Spec :** `docs/superpowers/specs/2026-12-02-webgames-design.md`. Sections utiles : « Contrat des règles », « Contrat de l'UI », « Cycle de vie d'un plugin », « Données pour l'IA », « Vérification », « Étapes 8–11 ».

**Noms et visuels originaux.** La spec cite Uno et Codenames comme exemples de *mécaniques*. On en reprend les règles de jeu, mais aucun nom, logo, illustration ni mise en page de carte de ces jeux commerciaux :
- noms : « Ricochet » et « Murmures » ;
- rendu : uniquement les jetons du thème La Croisée.

L'utilisateur peut renommer les jeux plus tard en ne changeant que `manifest.json`.

## Global Constraints

**Plugins et règles**
- Un plugin = `plugins-src/<id>/` avec `package.json` (`@webgames-plugin/<id>`, dépendance unique `@webgames/sdk: workspace:*`), `manifest.json`, `src/rules.ts` (+ `src/*.test.ts`), `ui/index.html`, `ui/main.ts`, `thumbnail.svg`. Rien dans `packages/` n'importe `plugins-src/`.
- Les règles tournent dans le bac à sable :
  - pas de `Math.random` ni de `Date` : le hasard passe uniquement par `ctx.random` ;
  - pas de timers, `crypto`, `performance` ni `console` ;
  - l'état est du JSON pur (objets, tableaux, nombres finis, chaînes, booléens, `null`).
- `legalActions` est obligatoire et exhaustif. Toute action qu'il liste doit être acceptée par `apply` ; toute action qu'il ne liste pas doit être refusée par `ctx.invalid` (ou par le schéma).
- Les vues filtrent l'information cachée : un joueur ne reçoit jamais la main d'un autre, ni la pioche, ni la clé de Murmures s'il n'est pas capitaine.

**UI des jeux**
- UI = DOM sans framework, `import '@webgames/sdk/theme.css'`, `connect()`.
- Couleurs de jeu `--wg-game-1..4`, avec l'encre `--wg-game-ink` pour le texte posé dessus. Contraste AA.
- Cases et cartes jouables = vrais `<button>` avec `aria-label` en français. Cibles ≥ 44 px. Fonctionne à 390 px de large.
- Textes en français, tutoiement.
- Animations ≤ `var(--wg-duration)`, coupées sous `prefers-reduced-motion`.

**Outillage**
- `corepack pnpm` ; pnpm `minimumReleaseAgeExclude` interdit (politique anti chaîne d'approvisionnement).
- TS strict, `noUncheckedIndexedAccess`, ESM. Commits conventionnels terminés par :
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01KXYiDdg5pQBFDSBeeJpSVp
  ```
- Conserver les fins de ligne existantes de chaque fichier : certains sont en CRLF.

## Review Focus

1. **Pioche vide dans Ricochet.** Pioche et défausse épuisées, et le joueur doit piocher : on ne bloque pas. `draw` pioche ce qui reste (éventuellement rien) puis rend la main à `pass`, et la simulation ne s'enlise jamais (`STALLED`). Tests : Task 2 « pioche et défausse vides » et simulation 1000 parties.
2. **Joueur qui quitte ou ne joue plus.** Non géré en v1. Le guide le dit, et le moteur ne doit pas planter sur une action d'un siège inexistant : le moteur renvoie déjà `NOT_ACTIVE`. Test : Task 2 « siège hors partie → NOT_ACTIVE ».
3. **Indice interdit dans Murmures.** Mot présent sur la grille (sans tenir compte de la casse ni des accents), plusieurs mots, vide, chiffre hors 1–9 : refusés avec un message clair. Test : Task 4 « indices refusés ».
4. **Fuite d'information.** Un non-capitaine ne reçoit pas la clé, un joueur ne reçoit pas les cartes des autres (seulement leur nombre), et la pioche n'est jamais envoyée. Tests : Task 2 et Task 4 « vue filtrée ».
5. **Redémarrage du conteneur en pleine partie.** La partie reprend, et les jeux embarqués ne sont pas réinstallés en double ni renommés `.rejected` à chaque démarrage. Test : Task 6 « jeux embarqués idempotents » + vérification Task 8.

---

### Task 1: Noms des joueurs dans le pont, finitions du SDK

**Files:**
- Modify :
  - `packages/sdk/src/bridge.ts`, `packages/sdk/src/client.ts`, `packages/sdk/theme/theme.css` ;
  - `packages/web/src/plugin-frame.tsx`, `packages/web/src/pages/room.tsx` ;
  - `vitest.config.ts`, `package.json` (racine).
- Test : `packages/sdk/test/client.test.ts`, `packages/web/test/plugin-frame.test.tsx`

**Interfaces :**
- Produces :
  ```ts
  // bridge.ts
  export interface PlayerInfo { id: PlayerId; name: string }
  // HostToFrame 'init' devient : { wg: 1; type: 'init'; me: PlayerId; theme: Theme; players: PlayerInfo[] }
  // isHostToFrame : players = tableau (≤ 100) d'objets { id: string, name: string (1–24 car.) }, sinon rejet
  // client.ts — GameClient gagne :
  readonly players: readonly PlayerInfo[];   // [] avant init
  nameOf(id: PlayerId): string;              // pseudo, sinon `Joueur ${Number(id) + 1}`
  ```
  - `PluginFrame` reçoit une prop `players: PlayerInfo[]`. `room.tsx` la construit depuis `lobby.players` (`seat` → `id`).
  - Les sièges du lobby et les `PlayerId` du moteur sont les mêmes chaînes `"0".."n-1"` (à vérifier dans `packages/server/src/rooms/rooms.ts`).
  - Si `players` change après `ready`, l'hôte renvoie `init`.
- `theme.css` :
  - `.wg-toast` devient positionné (`position: fixed; inset-inline: 0; bottom: var(--wg-space-5); margin-inline: auto; width: max-content; max-width: calc(100% - 2 * var(--wg-space-4))`).
  - Nouvelle classe `.wg-sr-only` (texte réservé aux lecteurs d'écran).
- Racine :
  - `vitest.config.ts` inclut aussi `plugins-src/*/**/*.test.{ts,tsx}` ;
  - script `"pack:games": "node packages/sdk/dist/cli/index.js pack plugins-src/ricochet --out dist/games && node packages/sdk/dist/cli/index.js pack plugins-src/murmures --out dist/games"`.

- [ ] **Step 1: Tests**
  - client : `init` avec `players` → `client.players` égal, `nameOf('1') === 'Sacha'`, `nameOf('7') === 'Joueur 8'` ;
  - `init` dont un `name` fait 25 car. → ignoré ;
  - plugin-frame : `init` posté contient `players` ;
  - changement de `players` après `ready` → nouvel `init`.
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** PASS ; suite, typecheck, lint, build.
- [ ] **Step 5: Commit** `feat(sdk): transmettre les pseudos des joueurs aux jeux`

### Task 2: Règles de Ricochet (jeu de cartes)

**Files:** Create `plugins-src/ricochet/{package.json,manifest.json,tsconfig.json,vitest.config.ts,thumbnail.svg}`, `src/{cards.ts,rules.ts}`, Test `src/rules.test.ts`, `src/simulation.test.ts`

Partir de `node packages/sdk/dist/cli/index.js create-game ricochet --name Ricochet`, ou copier `packages/sdk/template`.

**Manifeste :**
- `id` `ricochet`, `name` `Ricochet`, `version` `1.0.0` ;
- `players` 2–10, `durationMinutes` 20, `tags` `["cartes","famille"]` ;
- description : « Débarrasse-toi de tes cartes avant les autres : même couleur ou même valeur, et gare aux ricochets. »

**Interfaces :**
- Produces (`cards.ts`) :
  ```ts
  export type Color = 'rouge' | 'bleu' | 'jaune' | 'vert';
  export type Value = '0'|'1'|'2'|'3'|'4'|'5'|'6'|'7'|'8'|'9' | 'passe' | 'demi-tour' | '+2' | 'joker' | 'joker+4';
  export interface Card { id: number; color: Color | null; value: Value }   // color null ⇔ joker / joker+4
  export function buildDeck(): Card[];   // 108 cartes, ids 0..107 stables
  export function canPlay(card: Card, top: Card, current: Color): boolean;
  ```
- Composition du paquet. Pour chaque couleur :
  - un 0 ;
  - deux de chaque 1–9 ;
  - deux `passe`, deux `demi-tour`, deux `+2`.
  - S'y ajoutent 4 `joker` et 4 `joker+4`.
- `rules.ts` :
  ```ts
  interface State { hands: Record<PlayerId, Card[]>; pile: Pile<Card>; color: Color; direction: 1 | -1;
    phase: 'play' | 'drawn'; drawnId: number | null; winner: PlayerId | null }
  interface View { hand: Card[]; counts: Record<PlayerId, number>; top: Card; color: Color; direction: 1 | -1;
    drawCount: number; phase: 'play' | 'drawn'; drawnId: number | null }
  actions : play { card: number; color?: Color }, draw {}, pass {}
  ```

**Règles (variante maison, figée ici) :**
- **Mise en place :**
  - mélange avec `ctx.random`, 7 cartes chacun, puis on retourne des cartes jusqu'à obtenir un chiffre (les cartes spéciales retournées vont sous la pioche) ;
  - `color` = couleur de cette carte ; le joueur `"0"` commence.
- **Jouer** une carte de la main si `canPlay` : même couleur que `color`, même valeur que le dessus, ou joker.
  - Joker et joker+4 exigent `color` dans le payload et fixent la couleur. On autorise le joker+4 sans restriction.
  - `passe` : le suivant saute son tour.
  - `demi-tour` : la direction s'inverse ; à 2 joueurs, il agit comme `passe`.
  - `+2` et `joker+4` : le suivant pioche 2 ou 4 et saute son tour. Pas de cumul.
- **Piocher** (phase `play` seulement) :
  - on pioche 1 carte, la phase passe à `drawn` et `drawnId` désigne cette carte ;
  - le joueur peut ensuite soit `play` de **cette** carte seulement (si jouable), soit `pass` ;
  - si la pioche ne donne rien (pioche et défausse vides), la phase passe aussi à `drawn` avec `drawnId: null` : seul `pass` est légal.
- **Pioches multiples :** `drawCards(pile, n, random)` reconstitue la pioche depuis la défausse en gardant la carte du dessus.
- **Fin de partie :** le premier dont la main est vide gagne. `endIf` → `{ winners: [p], scores }`. Le score de chacun est la somme des points des cartes restant en main :
  - chiffres : leur valeur ;
  - `passe`, `demi-tour`, `+2` : 20 ;
  - jokers : 50.
  - Le gagnant a 0.
- **Joueur actif :** un seul à la fois, via `ctx.setActive([ctx.nextPlayer(p, direction × saut)])`.
- **`legalActions(state, p)` :**
  - phase `play` : chaque `play` jouable (les jokers sont déclinés dans les 4 couleurs) + `draw` ;
  - phase `drawn` : `play` de la carte piochée si jouable (déclinée en couleurs si c'est un joker) + `pass`.
- **Messages `ctx.invalid` en français :**
  - « Cette carte n'est pas dans ta main » ;
  - « Cette carte ne se pose pas sur … » ;
  - « Choisis une couleur pour le joker » ;
  - « Tu ne peux jouer que la carte piochée » ;
  - « Pioche d'abord » ;
  - « Tu as déjà pioché ».

- [ ] **Step 1: Tests** (`createTestMatch`, graines fixes)
  - `buildDeck()` : 108 cartes, 25 par couleur, 8 jokers, ids uniques ;
  - mise en place : 7 cartes chacun et le dessus est un chiffre ;
  - jouer une carte compatible / incompatible ;
  - joker sans couleur → refusé, avec couleur → `color` change ;
  - `passe` à 3 joueurs : 0 → 2 ;
  - `demi-tour` à 3 joueurs : 0 → 2 puis direction −1 ;
  - `demi-tour` à 2 joueurs : rejoue ;
  - `+2` : le suivant a 9 cartes et saute son tour ;
  - pioche puis jouer une autre carte → refusé ;
  - pioche puis `pass` ;
  - « pioche et défausse vides » : `draw` → phase `drawn`, `drawnId null`, seul `pass` légal ;
  - « siège hors partie → NOT_ACTIVE » ;
  - « vue filtrée » : `view('1').view` n'a ni `hands` ni `pile`, et `counts['0'] === 7` ;
  - fin : main vide → `result.winners` et scores corrects ;
  - pour un état donné, chaque action de `legalActions` est acceptée par `tryAct` et un échantillon d'actions hors liste est refusé.
- [ ] **Step 2 : `simulation.test.ts`**
  - `simulate(game, { games: 1000, players: N, seed: 'ricochet' })` pour N ∈ {2, 4, 10} (1000 parties pour N=4, 200 pour les autres) : aucune `SimulationError`, toutes les parties ont un `result` ;
  - pour 50 enregistrements, `replaySteps` jusqu'au bout donne le même `result`.
- [ ] **Step 3:** FAIL. **Step 4:** Implémenter. **Step 5:** PASS ; suite, typecheck, lint.
- [ ] **Step 6: Commit** `feat(ricochet): règles du jeu de cartes Ricochet`

### Task 3: Interface de Ricochet

**Files:** Create `plugins-src/ricochet/ui/{index.html,main.ts,style.css}`, Modify `thumbnail.svg`

**Interfaces :**
- Consumes :
  - Task 1 : `connect()`, `client.nameOf`, `client.players` ;
  - Task 2 : `View`, `Card`, `Color`, les noms d'actions et les payloads.
- **Mise en page.** Elle remplit l'iframe et n'affiche pas d'en-tête de site, car l'hôte en a déjà une. De haut en bas :
  1. **Adversaires :** une rangée de pastilles rondes à l'initiale. La couleur suit le siège, `--wg-game-(siège mod 4 + 1)`, avec l'encre `--wg-game-ink`. Sous chaque pastille : son pseudo et son nombre de cartes. Le joueur actif porte un anneau `--wg-accent`.
  2. **Centre :**
     - la pioche : un dos de carte en `<button>` « Piocher » ;
     - la défausse : la carte du dessus ;
     - la couleur demandée : une pastille, plus le texte « Couleur : rouge » ;
     - une flèche de sens qui tourne de 180° quand la direction change.
  3. **Statut :** « À toi de jouer », « Au tour de Sacha », « Tu as pioché : joue-la ou passe » ou le résultat.
  4. **Ta main :** des `<button>` cartes, triés par couleur puis valeur. Les cartes non jouables restent visibles mais `aria-disabled="true"` et atténuées. Un bouton « Passer » apparaît en phase `drawn`.
- **Cartes.**
  - Rectangles arrondis à `var(--wg-radius)`, de 64×96 px (56×84 px sous 390 px), fond `--wg-game-n`.
  - La valeur s'affiche en grand, en Nunito 700, couleur `--wg-game-ink`. Les valeurs spéciales sont des icônes SVG en ligne : passe = cercle barré, demi-tour = deux flèches, +2 / +4 = texte.
  - Le joker a un fond `--wg-text` et quatre quartiers de couleur.
  - `aria-label` : « 7 rouge », « Joker », « Plus deux bleu ».
- **Choix de couleur d'un joker :** un `<dialog>` avec quatre `<button>` (« Rouge », « Bleu », « Jaune », « Vert »).
- **Fin de partie :** « Tu as gagné » ou « Victoire de Sacha », avec le tableau des scores.

- [ ] **Step 1: Test** (`ui/main.test.ts`, jsdom, faux `GameClient` injecté)
  - Le rendu d'une vue donne 7 boutons de main.
  - Une carte injouable est en `aria-disabled`.
  - Un clic sur un joker ouvre le choix de couleur, puis « Bleu » appelle `act('play', {card, color:'bleu'})`.
  - Le bouton « Passer » n'apparaît qu'en phase `drawn`.
  - Les noms viennent de `nameOf`.
  - Pour rendre cela possible, `main.ts` exporte `mount(root: HTMLElement, client: GameClient): void`, et le point d'entrée appelle `mount(document.getElementById('app')!, connect())`.
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** PASS. Vérifier aussi que `node packages/sdk/dist/cli/index.js pack plugins-src/ricochet --out .tmp-test-games` produit un zip accepté par `readPluginZip`.
- [ ] **Step 5: Commit** `feat(ricochet): interface du jeu de cartes`

### Task 4: Règles de Murmures (indices en équipes)

**Files:** Create `plugins-src/murmures/{package.json,manifest.json,tsconfig.json,vitest.config.ts,thumbnail.svg}`, `src/{words.ts,rules.ts}`, Test `src/rules.test.ts`, `src/simulation.test.ts`

**Manifeste :**
- `id` `murmures`, `name` `Murmures`, `version` `1.0.0` ;
- `players` 4–8, `durationMinutes` 15, `tags` `["mots","equipes"]` ;
- description : « Deux équipes, un capitaine chacune : un mot, un chiffre, et retrouvez vos mots sans réveiller le piège. »

**Interfaces :**
- Produces :
  ```ts
  // words.ts
  export const WORDS: readonly string[];   // ≥ 400 noms communs français, minuscules, sans espace, sans doublon ni le mot « indice »
  export function normalize(w: string): string;  // NFD, retire les diacritiques, minuscules, trim
  // rules.ts
  type Team = 'a' | 'b';
  type Kind = 'a' | 'b' | 'neutre' | 'piege';
  interface State { words: string[]; key: Kind[]; revealed: boolean[]; teams: Record<Team, PlayerId[]>;
    captains: Record<Team, PlayerId>; turn: Team; phase: 'indice' | 'devine';
    clue: { word: string; count: number } | null; guessesLeft: number; winner: Team | null; log: string[] }
  interface View { words: string[]; revealed: (Kind | null)[]; key: Kind[] | null /* capitaines seulement */;
    teams: Record<Team, PlayerId[]>; captains: Record<Team, PlayerId>; turn: Team; phase: 'indice' | 'devine';
    clue: { word: string; count: number } | null; guessesLeft: number; myTeam: Team; remaining: Record<Team, number> }
  actions : clue { word: string; count: number }, guess { index: number }, stop {}
  ```

**Règles (figées ici) :**
- **Mise en place.**
  - Équipes : `assignTeams(players, 2, random)`. L'équipe `a` est celle d'indice 0.
  - Capitaines : le premier membre de chaque équipe, dans l'ordre renvoyé.
  - Grille : 25 mots tirés de `WORDS` avec `random`, sans doublon.
  - Clé : 9 cases pour l'équipe qui commence (`a`), 8 pour `b`, 7 `neutre`, 1 `piege`, mélangées.
  - L'équipe `a` commence, en phase `indice` ; joueur actif = le capitaine de `a`.
- **`clue`** (le capitaine de l'équipe au tour, phase `indice`).
  - `word` = un seul mot de 1 à 30 caractères, lettres et tiret autorisés, sans espace.
  - `normalize(word)` ne doit être aucun mot **non révélé** de la grille.
  - `count` est compris entre 1 et 9.
  - Effet : `guessesLeft = count + 1`, phase `devine`. Joueurs actifs = les membres de l'équipe sauf le capitaine ; tout membre peut agir.
- **`guess { index }`** (un devineur de l'équipe au tour, phase `devine`, case non révélée). On révèle la case.
  - Case de sa couleur : `guessesLeft − 1`. Si l'équipe a tout trouvé, elle gagne. Si `guessesLeft` tombe à 0, le tour passe.
  - Case `neutre` ou adverse : le tour passe. Si l'adversaire a ainsi tout trouvé, l'adversaire gagne.
  - Case `piege` : l'équipe au tour perd immédiatement.
- **`stop`** (un devineur, après au moins une tentative pendant ce tour) : le tour passe.
- **Passer le tour :** `turn` change, phase `indice`, `clue: null`, joueur actif = le capitaine adverse.
- **Fin de partie :** `endIf` → `{ winners: membres de l'équipe gagnante }`.
- **Journal `log` :** des phrases courtes en français comme « Indice de l'équipe Ambre : forêt 2 » ou « fleuve : neutre ». Les vues l'envoient tel quel.
- **Noms d'équipe à l'écran :** `a` = « Ambre », `b` = « Azur ».
- **`legalActions`** :
  - capitaine en phase `indice` : `clue {word:'indice', count:n}` pour n = 1..3 (le mot « indice » ne figure jamais dans `WORDS`) ;
  - devineur en phase `devine` : un `guess` par case non révélée, plus `stop` si au moins une tentative a été faite.
- **Messages `ctx.invalid` :**
  - « Un seul mot, sans espace » ;
  - « Ce mot est sur la grille » ;
  - « Le chiffre va de 1 à 9 » ;
  - « Cette case est déjà révélée » ;
  - « Fais au moins une proposition avant de t'arrêter » ;
  - « Seul ton capitaine donne l'indice ».

- [ ] **Step 1: Tests**
  - `WORDS` : au moins 400 mots, sans doublon (après `normalize`), sans « indice » ;
  - mise en place à 4 joueurs : 2 équipes de 2, clé 9/8/7/1 ;
  - « vue filtrée » : `view(devineur).view.key === null` et `revealed` sans les cases cachées ; `view(capitaine).view.key` a une longueur de 25 ;
  - « indices refusés » : un mot de la grille avec une casse ou des accents différents, « deux mots », « », `count` 0 et 10, un devineur qui donne l'indice ;
  - deviner juste → `guessesLeft` décroît ; deviner neutre → le tour passe ; deviner le piège → l'adversaire gagne ;
  - `stop` sans tentative → refusé ;
  - trouver toutes ses cases → victoire ;
  - à 5 joueurs, les deux devineurs de l'équipe au tour sont actifs.
  - Pour un état donné, chaque action de `legalActions` est acceptée.
- [ ] **Step 2 : `simulation.test.ts`** : 1000 parties à 4 joueurs et 200 à 8, sans erreur ; 50 rejeux donnent un résultat identique.
- [ ] **Step 3:** FAIL. **Step 4:** Implémenter (la liste de mots se rédige à la main : objets, animaux, lieux, nature ; aucun nom propre). **Step 5:** PASS ; suite, typecheck, lint.
- [ ] **Step 6: Commit** `feat(murmures): règles du jeu d'indices en équipes`

### Task 5: Interface de Murmures

**Files:** Create `plugins-src/murmures/ui/{index.html,main.ts,style.css}`, Test `ui/main.test.ts`, Modify `thumbnail.svg`

**Interfaces :**
- Consumes :
  - Task 1 : `connect`, `nameOf` ;
  - Task 4 : `View`, `Kind`, `Team`, les actions.
- Comme Task 3, `main.ts` exporte `mount(root, client)`.

**Mise en page (de haut en bas) :**
- **Bandeau d'équipes.** Équipe Ambre (`--wg-game-3`) à gauche, équipe Azur (`--wg-game-2`) à droite. Pour chacune :
  - les mots restants en grand ;
  - les membres sous forme de pastilles avec leur pseudo ;
  - le capitaine marqué d'un badge « capitaine » ;
  - toi marqué « (toi) ».
- **Indice en cours.** Un grand mot et son chiffre, plus « Encore N essais ».
- **Grille 5×5 de `<button>`.**
  - Le mot est affiché en Nunito 700 et ne passe jamais à la ligne : la taille du texte s'adapte.
  - Case révélée : fond selon le type :

    | Type | Fond | Encre |
    |---|---|---|
    | `a` | `--wg-game-3` | `--wg-game-ink` |
    | `b` | `--wg-game-2` | `--wg-game-ink` |
    | `neutre` | `--wg-border` | normale |
    | `piege` | `--wg-text` | `--wg-surface`, plus une icône SVG de crâne stylisé |

  - Pour le capitaine, les cases non révélées montrent la clé en bordure épaisse de 3 px de la couleur du type, avec un libellé `wg-sr-only` (« à Ambre »).
  - Les cases ne sont cliquables que pour un devineur de l'équipe au tour, en phase `devine`.
  - `aria-label` : « fleuve », « fleuve, révélé : neutre ».
- **Capitaine au tour, phase `indice`.** Un formulaire avec :
  - un `<input>` « Ton indice » ;
  - un `<select>` « Nombre » (1–9) ;
  - un bouton « Donner l'indice ».
- **Devineur au tour.** Un bouton « On s'arrête là », affiché après au moins une proposition.
- **Statut.**
  - « Ton capitaine réfléchit… »
  - « À ton équipe de deviner »
  - « L'équipe Azur joue »
  - en fin de partie : « L'équipe Ambre gagne ! »
- **Journal.** Les 5 dernières entrées de `log`, en texte atténué.
- **Sous 390 px.** La grille garde 5 colonnes, les mots rétrécissent jusqu'à 11 px, et le bandeau d'équipes passe en deux lignes.

- [ ] **Step 1: Tests**
  - 25 boutons ;
  - devineur hors tour → boutons désactivés ;
  - capitaine en phase `indice` → formulaire présent ; envoi → `act('clue', {word, count})` ;
  - clic sur une case en phase `devine` → `act('guess', {index})` ;
  - capitaine → la clé est rendue (classe ou libellé « à Ambre ») ; devineur → aucune clé dans le DOM ;
  - `nameOf` est utilisé pour les membres.
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** PASS ; le pack de `plugins-src/murmures` est accepté par `readPluginZip`.
- [ ] **Step 5: Commit** `feat(murmures): interface du jeu d'indices`

### Task 6: Serveur prêt pour la production

**Files:**
- Modify :
  - `packages/server/src/config.ts`, `src/main.ts`, `src/http/routes.ts` ;
  - `src/plugins/registry.ts` ou `installer.ts` (là où `ALREADY_INSTALLED` est levé).
- Test : `packages/server/test/{config,main,http}.test.ts`

**Interfaces :**
- Produces :
  - `ServerConfig.trustProxy: boolean`, lu depuis `TRUST_PROXY` (`"1"` ou `"true"` → `true` ; défaut `false`).
  - `ServerConfig.bundledPluginsDir: string | null`, lu depuis `BUNDLED_PLUGINS_DIR` (défaut `null`).
- **Limitation admin.** Avec `trustProxy`, l'IP qui compte est le **dernier** élément de `X-Forwarded-For`, c'est-à-dire celui ajouté par le proxy de confiance ; repli sur `socket.remoteAddress`. Sans `trustProxy`, l'en-tête est ignoré.
- **Jeux embarqués.** Au démarrage, avant la boîte de dépôt, chaque `*.zip` de `bundledPluginsDir` est installé.
  - `ALREADY_INSTALLED` est ignoré silencieusement.
  - Toute autre erreur est journalisée en `warn`.
  - Les fichiers ne sont jamais déplacés : le dossier est en lecture seule dans l'image.

- [ ] **Step 1: Tests**
  - config : défauts, puis `TRUST_PROXY=1` ;
  - http : 5 échecs admin avec `X-Forwarded-For: 1.1.1.1, 2.2.2.2` et `trustProxy` → un 6e venant de `X-Forwarded-For: 1.1.1.1, 3.3.3.3` n'est **pas** bloqué ; le même 6e depuis `2.2.2.2` est bloqué ; sans `trustProxy`, l'en-tête n'a aucun effet ;
  - main, « jeux embarqués idempotents » : deux démarrages successifs avec le même `bundledPluginsDir` → le catalogue contient le plugin, aucun `warn`, et le zip est toujours là.
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** PASS ; suite, typecheck, lint.
- [ ] **Step 5: Commit** `feat(server): proxy de confiance et jeux embarqués`

### Task 7: Image Docker et déploiement

**Files:** Create `Dockerfile`, `.dockerignore`, `docker-compose.yml`, `docs/deploiement.md`

**Contenu imposé :**
- **`Dockerfile` multi-étapes :**
  - Étape `build` (`node:24-bookworm-slim`) :
    - `corepack enable` ;
    - copie du dépôt (filtré par `.dockerignore`) ;
    - `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm pack:games` ;
    - `pnpm deploy --filter @webgames/server --prod /out` ; vérifier que `pnpm deploy` embarque les paquets du workspace dont le serveur dépend à l'exécution, sinon ajuster.
  - Étape finale (`node:24-bookworm-slim`), qui copie :
    - `/out` vers `/app` ;
    - `packages/web/dist` vers `/app/web` ;
    - `dist/games/*.zip` vers `/app/games`.
  - Variables d'environnement :
    - `NODE_ENV=production` ;
    - `DATA_DIR=/data` ;
    - `WEB_DIR=/app/web` ;
    - `BUNDLED_PLUGINS_DIR=/app/games` ;
    - `PORT=3000` ;
    - `HOST=0.0.0.0` ;
    - `TRUST_PROXY=1`.
  - Le reste de l'étape finale :
    - utilisateur `node` (non root) ;
    - `VOLUME /data`, `EXPOSE 3000` ;
    - `HEALTHCHECK` = `node -e` qui fait un `fetch('http://127.0.0.1:3000/api/catalog')` et sort en 1 si le statut n'est pas 200 ;
    - `CMD ["node", "dist/cli.js", "start"]`, en adaptant le chemin à la structure de `/app`.
- **`.dockerignore` :** `node_modules`, `**/node_modules`, `**/dist`, `data`, `.git`, `.superpowers`, `*.zip`, `.tmp-test*`, `coverage`, `**/*.tsbuildinfo`.
- **`docker-compose.yml` :**
  - service `la-croisee` construit depuis `.` ;
  - `restart: unless-stopped` ;
  - `ports: ["127.0.0.1:3000:3000"]`, donc exposé seulement au reverse proxy local ;
  - `env_file: .env` (`ADMIN_TOKEN`, `ALLOWED_ORIGINS`) ;
  - `volumes: ["./data:/data"]`.
- **`docs/deploiement.md`** (≤ 60 lignes, en français) :
  1. Prérequis.
  2. `.env` : générer `ADMIN_TOKEN` avec `openssl rand -base64 48`, et `ALLOWED_ORIGINS=https://<domaine>`.
  3. `docker compose up -d --build`.
  4. Bloc nginx complet :
     - `client_max_body_size 10m` ;
     - `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for` ;
     - mise à niveau WebSocket sur `/ws` (`proxy_http_version 1.1`, `Upgrade`, `Connection "upgrade"`, `proxy_read_timeout 1h`) ;
     - `limit_req_zone` / `limit_req` sur `/api/`, et `limit_conn`.
  5. Mise à jour : `git pull && docker compose up -d --build`. Les parties en cours gardent leur version.
  6. Sauvegarde : copier `./data`, qui contient `webgames.db` et `plugins/`.
  7. Export pour l'IA : `docker compose exec la-croisee node dist/cli.js export --plugin ricochet --out /data/ricochet.jsonl`.
  8. Dépannage : « site web absent » dans les journaux.

- [ ] **Step 1:** `docker build -t la-croisee:test .` réussit.
- [ ] **Step 2:** Lancer le conteneur avec un `ADMIN_TOKEN` de test : `docker run -d --name lc-test -p 3001:3000 -e ADMIN_TOKEN=… -e ALLOWED_ORIGINS=http://localhost:3001 la-croisee:test`. Vérifier :
  - `curl -s localhost:3001/api/catalog` liste `ricochet` et `murmures` ;
  - `curl -sI localhost:3001/` renvoie 200 avec la CSP du site ;
  - `docker inspect` passe à `healthy` en moins de 60 s ;
  - `docker restart lc-test`, puis les journaux ne contiennent ni `rejected` ni `warn`.
- [ ] **Step 3:** Nettoyer avec `docker rm -f lc-test`. Corriger tout écart trouvé.
- [ ] **Step 4: Commit** `feat: image Docker et guide de déploiement`

### Task 8: Guide « créer un jeu » et modèle à jour

**Files:** Create `docs/creer-un-jeu.md`, Modify `packages/sdk/template/src/{rules.ts,rules.test.ts}`, Create `packages/sdk/template/src/simulation.test.ts`, Modify `packages/sdk/template/ui/main.ts`

**Contenu :**
- **Le modèle** a `legalActions` et un `simulation.test.ts`. Son UI suit le patron `mount(root, client)` et affiche les noms avec `nameOf`.
- **`docs/creer-un-jeu.md`**, écrit pour Claude et pour un développeur, en français, au plus 200 lignes :
  1. **Créer :** `node packages/sdk/dist/cli/index.js create-game <id> --name "<Nom>"`.
  2. **Anatomie :** `manifest.json` (champs et limites), `src/rules.ts`, `ui/`.
  3. **Contrat des règles :**
     - `setup`, `actions` (schéma `z` + `apply`), `ctx.invalid`, `ctx.setActive`, `ctx.nextPlayer`, `ctx.random` ;
     - `playerView` = ce qu'un joueur a le droit de voir ;
     - `endIf` ;
     - `legalActions` exhaustif.
  4. **Interdits du bac à sable :**
     - pas de `Math.random`, `Date`, timers, `crypto`, `performance` ni `console` ;
     - l'état est en JSON pur ;
     - un `defineGame<S>` explicite désactive l'inférence des payloads.
  5. **UI :** `connect()`, `onView`, `act`, `nameOf`, `theme.css` (variables et classes `wg-`), clair et sombre automatique, accessibilité.
  6. **Tester :** `createTestMatch`, plus la simulation de 1000 parties et le rejeu. Prendre Ricochet et Murmures comme exemples.
  7. **Empaqueter et installer :** `pack`, la page `/admin` ou la boîte de dépôt, la mise à jour de version.
  8. **Données pour l'IA :** `simulate`, `replay`, `export`.
  9. **Limites v1 :**
     - pas de départ de joueur en cours de partie ;
     - deux onglets d'un même navigateur partagent la même session ;
     - pas de timers.

- [ ] **Step 1:** Le test `cli.test.ts` existant (création depuis le modèle) passe toujours. Ajouter : un jeu créé depuis le modèle passe sa propre simulation, en exécutant `simulate` sur le modèle copié.
- [ ] **Step 2:** Suite complète, typecheck, lint et build au vert.
- [ ] **Step 3: Commit** `docs: guide « créer un jeu » et modèle avec simulation`

### Task 9: Vérification de bout en bout

**Files :** aucun nouveau fichier. Les corrections vont dans le module concerné, avec un test.

- [ ] **Step 1:** Tout passe au vert : `corepack pnpm install --frozen-lockfile && corepack pnpm test && corepack pnpm typecheck && corepack pnpm lint && corepack pnpm build && corepack pnpm pack:games`.
- [ ] **Step 2:** Démarrer le conteneur `la-croisee:test` de Task 7 sur le port 3001. Dans Chrome, avec l'outil d'automatisation, sur deux onglets d'origines distinctes (`localhost:3001` et `127.0.0.1:3001`, toutes deux listées dans `ALLOWED_ORIGINS`) :
  - **Ricochet à 2 :** créer, rejoindre, lancer ; jouer au moins 6 coups, dont une pioche et un joker avec choix de couleur ; les pseudos s'affichent.
  - **Murmures :** il faut 4 joueurs, donc 4 origines ou profils. À défaut, vérifier la mise en place et les vues via `simulate` / `replay` et l'affichage capitaine/devineur sur 2 onglets d'un salon de 4 rempli par l'API (`POST /api/rooms/:code/join` en `curl`).
  - Console sans erreur ; captures clair et sombre de chaque jeu.
- [ ] **Step 3:** Corriger les écarts. Consigner le résultat dans le rapport.
