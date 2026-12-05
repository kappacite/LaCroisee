# Zénith Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ajouter à La Croisée « Zénith », jeu de dés et de cartes compétitif de 2 à 6 joueurs (se débarrasser de tous ses dés), règles appliquées par le jeu, interface d'après le canevas validé.

**Architecture:** Plugin `plugins-src/zenith`, même structure que Caravane. Logique pure dans `src/core.ts` (dés, cartes, pioche), le déroulé dans `src/rules.ts` (`defineGame`, une fonction `check()` unique pour `apply`, `legalActions` et les actifs). UI vanilla TS dans `ui/`, scène fixe 1366×768 mise à l'échelle (`--s`) comme Caravane.

**Tech Stack:** TypeScript, `@webgames/sdk` (defineGame, zod, testing, simulate), vitest + jsdom, esbuild via `webgames pack`.

**Spec:** `docs/superpowers/specs/2026-12-05-zenith-design.md` · **Maquettes :** https://claude.ai/artifact/MBCzoBsnftX9v8BHJzVvtV (page « #1 Zénith » : `Main.dc.html`, `ZenithTour.dc.html`, `ZenithCarte.dc.html`) · **Règles source :** `docs/prochains/#1.txt`

## Global Constraints

- Manifest : id `zenith`, nom « Zénith », `players {min:2,max:6}`, `durationMinutes 20`, `engineApi ^1.0.0`, version `1.0.0`, tags `["des","cartes","course"]`, description « Course de montgolfières aux dés : larguez tous vos sacs de lest le premier, à coups de cartes de vol. »
- Dé : 6 faces `['soleil','soleil','soleil','courrier','corde','nuage']`, tirées par `ctx.random.int(6)`. 4 dés et 3 cartes par joueur au départ.
- Cartes (36 = 12 × 3) : `calme` 0, `vent` 0, `courrier` 1, `bourrasque` 1, `larguer` 1, `grappin` 1, `troc` 2, `tempete` 2, `alize` 2, `tourbillon` 2, `abordage` 3, `grandLargage` 3 ; noms affichés : Calme plat, Vent tournant, Courrier express, Bourrasque, Larguer un sac, Grappin, Troc, Tempête, Alizé, Tourbillon, Abordage, Grand largage.
- Sièges = ordre de `ctx.players` (sens horaire) ; « gauche » = joueur suivant dans l'ordre des sièges, « droite » = précédent.
- Bac à sable : pas de `Math.random`, `Date`, timers ; état JSON pur.
- Imports relatifs avec l'extension `.ts` (`allowImportingTsExtensions`).
- UI : règles de `docs/creer-un-jeu.md` §5 (`textContent`, `type="button"`, `aria-live`, refus en `.wg-toast role="alert"`) ; ballons distingués par couleur ET motif (Coquelicot rayure verticale, Lagon bandes, Prune pois, Moutarde croix, Pomme deux rayures, Rose vague) ; faces de dé par forme ET couleur.
- DA : palette ciel d'aube (#8EC3EC → #FFE6CC → #FFD3A8), Encre #23324A, Toile #FFF8EE, Brûleur #C2452D ; bandeau de coût des cartes vert #2E8A6B (0), bleu #1F6FA8 (1), ambre #C27A12 (2), rouge #C2452D (3) ; Lilita One titres/compteurs, Nunito texte ; composants comme le canevas. Polices woff2 dans `ui/fonts/` copiées depuis `C:/Users/denoe/AppData/Local/Temp/claude/s/142317878186/scratchpad/fonts-trois/` (`lilita-one.woff2`, `nunito.woff2`, déjà téléchargées avec l'accord de l'utilisateur ; si le dossier a disparu, demander au contrôleur).
- Textes en français, vocabulaire de la spec (ballon, sac, Soleil, Courrier, Corde, Nuage, zénith, carnet de bord).

## Review Focus

1. **Fuite d'information** : la vue ne contient jamais la main d'un autre, ni la carte prise par Grappin ou à l'aveugle (journal : « une carte »), ni les cartes gardées en secret par Tempête/Bourrasque avant validation. Test : Task 2.
2. **Victoire au milieu d'un effet** : donner son dernier dé, Grand largage avec 1 dé, Abordage/Tourbillon qui laisse quelqu'un à 0 (impossible en pratique, mais l'ordre « actif puis sens de jeu » doit être codé) → fin immédiate, plus aucune action acceptée. Test : Task 2.
3. **Choix d'un autre joueur pendant le tour** : Bourrasque (la victime choisit) et Tempête (tous ceux à plus de 2 cartes, en même temps) rendent actifs les bons joueurs, puis le tour finit ; l'actif ne peut rien faire en attendant. Test : Task 2.
4. **Pioche épuisée** : défausse remélangée ; pioche et défausse vides → choix d'un adversaire et d'une position (aveugle) ; personne n'a de carte → rien. Test : Tasks 1–2.
5. **Vent tournant et Calme plat** : le sens s'inverse et le même joueur rejoue tout de suite ; un joueur avec 2 Calme plat saute 2 tours de suite (un par passage). Test : Task 2.

---

### Task 1: Squelette, dés, cartes, pioche (`src/core.ts`)

**Files:**
- Create: `plugins-src/zenith/` via `create-game` (comme Caravane), puis `src/core.ts`, `src/core.test.ts`
- Modify: `manifest.json`, `tsconfig.json` (comme Caravane), `package.json` racine (`typecheck` + `tsc -p plugins-src/zenith`, `pack:games` + `pack plugins-src/zenith --out dist/games`)

**Interfaces — Produces (`src/core.ts`) :**
```ts
export type Face = 'soleil' | 'courrier' | 'corde' | 'nuage';
export type Kind = 'calme' | 'vent' | 'courrier' | 'bourrasque' | 'larguer' | 'grappin' | 'troc' | 'tempete' | 'alize' | 'tourbillon' | 'abordage' | 'grandLargage';
export const FACES: readonly Face[];                     // les 6 faces du dé, dans l'ordre des Global Constraints
export const CARDS: Record<Kind, { name: string; cost: 0 | 1 | 2 | 3; text: string }>;
export function deck(): Kind[];                          // 36 cartes, ordre fixe
export function roll(n: number, random: Random): Face[]; // n dés
export const count: (faces: Face[], f: Face) => number;
export interface Pile { draw: Kind[]; discard: Kind[] }
/** Pioche 1 carte : pioche vide → défausse mélangée devient la pioche. Retourne null si les deux sont vides. */
export function drawOne(p: Pile, random: Random): Kind | null;
export function neighbour(seats: PlayerId[], p: PlayerId, dir: 'gauche' | 'droite'): PlayerId;
```
- [ ] **Step 1: Tests qui échouent**
```ts
it('deck : 36 cartes, 3 de chaque sorte', ...);
it('roll : n faces parmi FACES, déterministe à graine égale', ...);
it('drawOne remélange la défausse quand la pioche est vide et retourne null quand tout est vide', ...);
it('neighbour : gauche = suivant, droite = précédent, en boucle', ...);
it('CARDS : coûts 0,0,1,1,1,1,2,2,2,2,3,3', ...);
```
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** `corepack pnpm vitest run plugins-src/zenith` → PASS.
- [ ] **Step 5: Commit** `feat(zenith): squelette, dés, cartes et pioche`

### Task 2: Règles (`src/rules.ts`)

**Files:** Modify `src/rules.ts`, `src/rules.test.ts`, `src/simulation.test.ts` (remplacent le modèle)

**Interfaces — Consumes:** Task 1. **Produces :**
```ts
export type Step = 'lancer' | 'donner' | 'jouer';
export type Pending =
  | { k: 'bourrasque'; victim: PlayerId }                       // la victime choisit la carte gardée
  | { k: 'tempete'; waiting: PlayerId[] }                       // chacun garde 2 cartes
  | { k: 'aveugle'; drawer: PlayerId; left: number; then: 'donner' | 'fin' }; // pioche à l'aveugle (pioche et défausse vides)
export interface State {
  seats: PlayerId[]; dice: Record<string, number>; hands: Record<string, Kind[]>; calme: Record<string, number>;
  pile: Pile; dir: 1 | -1; turn: PlayerId; step: Step; faces: Face[]; toGive: number; // Cordes restant à donner
  pending: Pending | null; replay: boolean; winner: PlayerId | null; log: string[]; startRolls: string[];
}
export interface View {
  seats: PlayerId[]; me: PlayerId; hand: Kind[];
  dice: Record<string, number>; cards: Record<string, number>; calme: Record<string, number>;
  drawCount: number; discardCount: number; lastDiscard: Kind | null; dir: 1 | -1;
  turn: PlayerId; step: Step; faces: Face[]; toGive: number; suns: number; corde2: boolean; // corde2 = ≥2 Cordes (Larguer interdit)
  pending: { k: Pending['k']; who: PlayerId[] } | null; winner: PlayerId | null; log: string[];
}
```
Actions (zod) :
- `lancer {}` (à son tour, étape `lancer`) : lance ses dés, pioche 1 carte par Courrier (pioche à l'aveugle si nécessaire → `pending aveugle`), `toGive` = Cordes, étape `donner` (ou `jouer` si 0).
- `donner { to }` : un dé à un adversaire ; `toGive--` ; à 0 → `jouer`. Vérifier la victoire après chaque don.
- `jouer { card, target?, dir?, keep? }` : coût ≤ Soleils (0 toujours) ; conditions : Bourrasque cible avec ≥2 cartes, Larguer interdit si ≥2 Cordes, Grappin cible avec des cartes (sinon pioche 1 si personne n'en a), Calme plat/Troc/Abordage cible adversaire, Alizé/Tourbillon `dir`. Effet, défausse, puis fin du tour sauf `pending` ou Vent tournant (rejoue : nouveau tour du même joueur, `dir` inversé).
- `terminer {}` (étape `jouer`) : fin du tour sans carte.
- `garder { cards: Kind[] }` : Bourrasque (1 carte) / Tempête (2 cartes) — multiensemble inclus dans la main du joueur.
- `aveugle { from, index }` : prend la carte `index` de la main de `from` (index < taille).
- Fin du tour : joueur suivant dans le sens `dir` ; s'il a des Calme plat : `calme--`, journal « saute son tour », on passe au suivant (boucle).
- Mise en place : 4 dés, 3 cartes ; lancers de départ automatiques (`startRolls` pour le journal), ex æquo relancent jusqu'à départage.
- Victoire : `winner` dès qu'un joueur a 0 dé (ordre : actif puis sens de jeu si plusieurs) ; `endIf` → `{ winners: [winner] }`.
- Actifs : le joueur du tour ; `pending` → `who` de l'attente (victime, joueurs Tempête restants, le piocheur).
- Raisons de refus en français (« Il te faut 2 Soleils pour jouer Troc. », « Donne d'abord tes Cordes. », « Inès n'a pas 2 cartes. »).
- Journal : nomme les joueurs `@{id}` (l'UI substitue les pseudos), jamais une carte cachée.

- [ ] **Step 1: Tests qui échouent** (`createTestMatch(rules, { players })`, états forcés via `m.state`) :
```ts
it('mise en place : 4 dés et 3 cartes chacun, premier joueur = le plus de Soleils', ...);
it('lancer pioche 1 carte par Courrier puis demande de donner chaque Corde', ...);
it('jouer une carte trop chère est refusé avec le nombre de Soleils', ...);
it('Larguer un sac interdit avec 2 Cordes', ...);
it('Bourrasque : la victime devient active, garde 1 carte, le tour passe ensuite', ...);      // Review Focus 3
it('Tempête : tous ceux à plus de 2 cartes choisissent, en parallèle', ...);                    // Review Focus 3
it('Vent tournant inverse le sens et le même joueur rejoue', ...);                              // Review Focus 5
it('Calme plat ×2 : deux tours sautés', ...);                                                   // Review Focus 5
it('Alizé et Tourbillon : mains / dés passent au voisin du sens choisi', ...);
it('donner son dernier dé fait gagner tout de suite ; plus aucune action acceptée', ...);       // Review Focus 2
it('Grand largage avec 1 dé : victoire', ...);                                                  // Review Focus 2
it('pioche et défausse vides : pioche à l aveugle chez un adversaire', ...);                   // Review Focus 4
it('la vue ne contient pas la main des autres ni la carte volée par Grappin', ...);             // Review Focus 1
it('legalActions = exactement les coups acceptés', ...);                                        // 30 états aléatoires, comme Caravane
```
`simulation.test.ts` : 200 parties × 2 à 6 joueurs au bot aléatoire, terminées (limite de sécurité 3000 actions) et rejouées à l'identique.
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(zenith): règles`

### Task 3: Interface — tour, dés, dons, main

**Files:** Create `ui/art.ts` (ballon SVG par siège, dé, carte), `ui/main.ts`, `ui/style.css`, `ui/fonts/lilita-one.woff2`, `ui/fonts/nunito.woff2`, `ui/main.test.ts` ; Modify `ui/index.html`

**Interfaces — Produces :** `mount(root, client)` ; `art.ts` : `ballon(seatIndex: number, taille: number): SVGElement`, `de(f: Face, taille: number): HTMLElement`, `carte(k: Kind | null, largeur: number): HTMLElement` (null = dos).

Écran (reproduire `ZenithTour.dc.html`) : ballons des adversaires en arc en haut (pseudo, sacs, cartes, Calme plat), plateau central « À toi, … » avec les dés du lancer rangés par face, étapes (Lancer / Piocher / Donner / Jouer), mon ballon et ma main en bas (cartes trop chères à 50 %), carnet de bord à droite, bouton « Lancer » / « Terminer le tour ». Donner : cliquer un ballon adverse envoie `donner {to}`.
- [ ] **Step 1: Tests qui échouent** (jsdom, modèle Caravane) :
```ts
it('à mon tour étape lancer, le bouton Lancer envoie lancer', ...);
it('étape donner : cliquer un ballon adverse envoie donner {to}', ...);
it('une carte trop chère est désactivée', ...);
it('les pseudos passent par textContent', ...);
it('chaque dé et chaque ballon a un aria-label (pas seulement une couleur)', ...);
```
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(zenith): interface du tour`

### Task 4: Interface — cartes ciblées, choix, victoire ; empaquetage

**Files:** Modify `ui/main.ts`, `ui/style.css`, `ui/main.test.ts`, `plugins-src/zenith/thumbnail.svg`

Écrans (reproduire `ZenithCarte.dc.html`) : panneau « Jouer X ? » (coût, cible : ballons valides en pointillé, invalides grisés avec raison), choix du sens (Alizé, Tourbillon), panneau de la victime (Bourrasque : garder 1 ; Tempête : garder 2), pioche à l'aveugle (adversaire puis dos de cartes), bandeau d'attente « Inès choisit… » pour les autres, bannière de victoire « X atteint le zénith ! ». Vignette originale : montgolfières dans un ciel d'aube.
- [ ] **Step 1: Tests qui échouent :**
```ts
it('Bourrasque : seuls les ballons avec 2 cartes sont cliquables ; Jouer sur X envoie jouer {card, target}', ...);
it('victime de Bourrasque : choisir une carte puis Garder envoie garder {cards:[k]}', ...);
it('Tempête : garder exactement 2 cartes', ...);
it('Tourbillon : choisir gauche envoie jouer {card, dir:"gauche"}', ...);
it('victoire : bannière avec le pseudo du gagnant', ...);
it('carnet de bord en aria-live', ...);
```
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** `corepack pnpm test && corepack pnpm typecheck && corepack pnpm lint && corepack pnpm build && corepack pnpm pack:games` → vert, `dist/games/zenith-1.0.0.zip` présent.
- [ ] **Step 5: Commit** `feat(zenith): cartes ciblées, choix, victoire et empaquetage`
