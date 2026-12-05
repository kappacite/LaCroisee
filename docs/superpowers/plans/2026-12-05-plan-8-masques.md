# Masques Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ajouter à La Croisée « Masques », jeu de bluff et de placement de 2 à 5 joueurs (6 manches, 10 personnages, variante à 2), règles appliquées par le jeu, interface d'après le canevas validé.

**Architecture:** Plugin `plugins-src/masques`, même structure que Caravane. Logique pure dans `src/core.ts` (cortège, piles, cibles et actions des personnages, Traquenard), déroulé dans `src/rules.ts` (`defineGame`, une fonction `check()` unique pour `apply`, `legalActions` et les actifs). UI vanilla TS dans `ui/`, scène 1366×768 mise à l'échelle (`--s`).

**Tech Stack:** TypeScript, `@webgames/sdk`, vitest + jsdom, esbuild via `webgames pack`.

**Spec:** `docs/superpowers/specs/2026-12-05-masques-design.md` · **Maquettes :** https://claude.ai/artifact/MBCzoBsnftX9v8BHJzVvtV (page « #2 Masques » : `MasquesDA.dc.html`, `MasquesPlacement.dc.html`, `MasquesResolution.dc.html`) · **Règles source :** `docs/prochains/#2.txt`

## Global Constraints

- Manifest : id `masques`, nom « Masques », `players {min:2,max:5}`, `durationMinutes 30`, `engineApi ^1.0.0`, version `1.0.0`, tags `["bluff","cartes","placement"]`, description « Bal masqué au palais : placez vos invités dans le cortège, laissez-les masqués pour gagner la Faveur, ou démasquez-les pour frapper. »
- Personnages (id → nom) : `duelliste` Duelliste, `garde` Garde, `espionne` Espionne, `pretendant` Prétendant, `comtesse` Comtesse, `comedien` Comédien, `poison` Poison, `decret` Décret, `traquenard` Traquenard, `complot` Complot.
- Maisons (index → nom, couleur, emblème) : 0 Émeraude #2F8F72 losange, 1 Saphir #3D63B8 cercle pointé, 2 Rubis #C23B4A triangle, 3 Ambre #C77E1F croissant, 4 Améthyste #8A5BB8 étoile. Joueur i → maison i ; à 2 joueurs, joueur 0 → maisons 0 et 2, joueur 1 → maisons 1 et 3.
- 6 manches ; 3 cartes au vestiaire par maison (`ctx.random`) ; 1 Faveur au départ ; premier joueur tiré au hasard, puis passe au suivant dans l'ordre des sièges à chaque fin de résolution.
- Sièges = ordre de `ctx.players` (sens horaire). Bac à sable : pas de `Math.random`, `Date`, timers ; état JSON pur. Imports relatifs en `.ts`.
- UI : règles de `docs/creer-un-jeu.md` §5 ; maisons par couleur ET emblème.
- DA : Velours #2A0E17, Bordeaux #5A1628 (tapis du cortège), Or #D9B45B (Faveur, actions, halo), Ivoire #F3E7D3 (cartes) ; Cinzel titres et noms, Manrope texte ; dos de carte = couleur de la maison + masque noir + liseré or ; jeton de Faveur or « F ». Polices woff2 dans `ui/fonts/` copiées depuis `C:/Users/denoe/AppData/Local/Temp/claude/s/142317878186/scratchpad/fonts-trois/` (`cinzel.woff2`, `manrope.woff2`, téléchargées avec l'accord de l'utilisateur ; dossier disparu → demander au contrôleur).
- Textes en français, vocabulaire de la spec (invité, masqué/démasqué, cortège, Faveur, quitter le bal, vestiaire, gazette).

## Review Focus

1. **Fuite d'information** : un invité masqué d'un autre n'apparaît jamais par son personnage (vue, journal, cibles proposées, refus) ; le vestiaire jamais. Test : Task 2.
2. **Curseur de résolution** : carte découverte sous une carte partie → résolue juste après ; Décret qui déplace une carte derrière / devant le curseur ; une carte jamais résolue deux fois par manche. Test : Task 1.
3. **Traquenard** : éliminé masqué par Duelliste, Garde, Poison, Comédien → l'attaquant part, +4 au propriétaire, rien à l'éliminateur ; démasqué par son propriétaire → +1, Faveur perdue ; à 2 joueurs, éliminé par l'autre maison du même joueur → part sans effet. Test : Task 1.
4. **Actions obligatoires et cibles uniques** : une seule cible possible → appliquée sans demander ; aucune cible (Comédien sans voisin démasqué) → rien ; auto-élimination autorisée et payée. Test : Tasks 1–2.
5. **Variante à 2** : deux maisons par joueur, 2 cartes de chaque en main, une carte de chaque maison posée par manche, pioche de 1 par maison après la résolution, piles jamais mixtes. Test : Task 2.

---

### Task 1: Squelette, cortège et personnages (`src/core.ts`)

**Files:** Create `plugins-src/masques/` (comme Caravane), `src/core.ts`, `src/core.test.ts` ; Modify `manifest.json`, `tsconfig.json`, `package.json` racine (`typecheck`, `pack:games`).

**Interfaces — Produces (`src/core.ts`) :**
```ts
export type Perso = 'duelliste' | 'garde' | 'espionne' | 'pretendant' | 'comtesse' | 'comedien' | 'poison' | 'decret' | 'traquenard' | 'complot';
export const PERSOS: Record<Perso, { name: string; text: string }>;
export const HOUSES: readonly { name: string; color: string }[];   // 5 maisons
export interface Invite { id: number; p: Perso; house: number; owner: PlayerId; masked: boolean; favor: number }
export type Cortege = Invite[][];                                    // piles de gauche à droite ; dernier élément = dessus
export type Where = { k: 'gauche' } | { k: 'droite' } | { k: 'centre' } | { k: 'pile'; i: number };
export function placeOptions(c: Cortege, house: number, round: number): Where[];
export function place(c: Cortege, inv: Invite, w: Where): void;
export const top: (c: Cortege, i: number) => Invite;
/** Choix possibles pour l'action de la carte du dessus en i (après démasquage ou démasquée). [] = rien à faire. */
export type Choice = { target?: number; copy?: number; to?: number };  // index de pile ; to = position d'insertion 0..len
export function choices(c: Cortege, i: number, scores: Record<string, number>): Choice[];
/** Applique l'action ; met à jour scores, éliminés, cortège ; gère Traquenard ; ne touche pas au curseur. */
export function act(s: { c: Cortege; scores: Record<string, number>; out: Invite[]; ally: (a: number, b: number) => boolean },
  i: number, ch: Choice, gained: number): string[];                 // lignes de journal ; gained = Faveur encaissée au démasquage (Complot)
/** Prochaine pile à résoudre : la plus à gauche, dessus non résolu, position ≥ last. null = fin. */
export function nextToResolve(c: Cortege, resolved: number[], last: number): number | null;
```
`ally(a,b)` dit si deux maisons sont au même joueur (2 joueurs) : la Comtesse compte `house` égale seulement ; Traquenard sans effet si l'attaquant est d'une maison alliée différente.
- [ ] **Step 1: Tests qui échouent**
```ts
it('placement : centre au tout début, puis bouts ; pile sur ses invités dès la manche 2, jamais sur une autre maison', ...);
it('Duelliste : premier ou dernier, lui-même compris ; +1 même sur soi', ...);
it('Garde : seulement un voisin ; Espionne : vole 1 au propriétaire d un voisin', ...);
it('Prétendant +2 seul démasqué de son nom ; Comtesse +1 +voisins de sa maison', ...);
it('Comédien : copie depuis sa place, jamais un Comédien, rien sans voisin démasqué ; copie Complot = Faveur à nouveau', ...);
it('Poison peut se viser lui-même ; puis part', ...);
it('Décret déplace la carte du dessus seule ; la carte dessous redevient active', ...);
it('Traquenard masqué éliminé : l attaquant part, +4, rien pour l éliminateur ; démasqué par son maître : +1 et part', ...); // Review Focus 3
it('nextToResolve : carte découverte à la même place résolue ensuite ; carte déplacée derrière sautée', ...);              // Review Focus 2
```
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** `corepack pnpm vitest run plugins-src/masques` → PASS.
- [ ] **Step 5: Commit** `feat(masques): squelette, cortège et personnages`

### Task 2: Règles (`src/rules.ts`)

**Files:** Modify `src/rules.ts`, `src/rules.test.ts`, `src/simulation.test.ts`

**Interfaces — Consumes:** Task 1. **Produces :**
```ts
export type Phase = 'placement' | 'resolution' | 'fin';
export interface State {
  seats: PlayerId[]; houses: Record<string, number[]>; hands: Record<string, Invite[]>; decks: Record<string, Invite[]>; // decks : variante à 2, clé = maison
  vestiaire: Invite[]; c: Cortege; scores: Record<string, number>; out: Invite[];
  round: number; phase: Phase; first: PlayerId; placer: PlayerId | null; placedThisRound: Record<string, number[]>; // maisons déjà posées
  resolved: number[]; last: number; current: number | null; decided: boolean; // current = pile en cours ; decided = démasquage choisi
  log: string[]; nextId: number;
}
export interface View {
  seats: PlayerId[]; me: PlayerId; houses: Record<string, number[]>; hand: Invite[]; deckCounts: Record<string, number>;
  cortege: { house: number; owner: PlayerId; masked: boolean; p: Perso | null; favor: number; height: number; resolved: boolean }[];
  scores: Record<string, number>; out: Invite[]; handCounts: Record<string, number>;
  round: number; phase: Phase; first: PlayerId; placer: PlayerId | null; current: number | null;
  waiting: { who: PlayerId; k: 'placer' | 'masque' | 'cible' } | null; options: Choice[]; whereOptions: Where[];
  winners: PlayerId[] | null; log: string[];
}
```
`p` n'est rempli que si l'invité est démasqué ou s'il est à moi.
Actions : `poser { card, where }` (placement, à son tour ; à 2 joueurs une carte de chaque maison, dans l'ordre de son choix) ; `masque { garder: boolean }` (propriétaire de la carte masquée en cours) ; `cible { choice }` (propriétaire, si `choices().length > 1`). Une seule option → appliquée automatiquement. Fin de manche : premier joueur suivant ; à 2 joueurs pioche 1 par maison ; après la 6e → `fin`, `endIf` → gagnants (Faveur max, puis cartes dans le cortège, puis partage), `scores`.
Actifs : le placeur ; en résolution, le propriétaire de la carte en cours.
- [ ] **Step 1: Tests qui échouent**
```ts
it('mise en place : 7 en main, 3 au vestiaire, 1 Faveur ; à 2 : 2 cartes de chaque maison', ...);
it('placement dans le sens horaire depuis le premier joueur ; poser ailleurs est refusé avec une raison', ...);
it('résolution : laisser masqué +1 sur la carte ; démasquer encaisse puis agit', ...);
it('carte déjà démasquée : l action se répète sans question si une seule cible', ...);   // Review Focus 4
it('fin de manche : le premier joueur passe au suivant ; à 2 chaque joueur pioche 1 par maison', ...); // Review Focus 5
it('fin : 6 manches, gagnant = Faveur max, égalité départagée par les cartes dans le cortège', ...);
it('la vue ne montre jamais le personnage d un invité masqué d un autre ni le vestiaire', ...);  // Review Focus 1
it('legalActions = exactement les coups acceptés', ...);
```
`simulation.test.ts` : 200 parties × 2 à 5 joueurs au bot aléatoire, terminées et rejouées à l'identique.
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(masques): règles`

### Task 3: Interface — placement, cortège, main

**Files:** Create `ui/art.ts` (carte face/dos, emblèmes, jeton de Faveur, icônes des personnages), `ui/main.ts`, `ui/style.css`, `ui/fonts/cinzel.woff2`, `ui/fonts/manrope.woff2`, `ui/main.test.ts` ; Modify `ui/index.html`

Écran (reproduire `MasquesPlacement.dc.html`) : bandeau (Manche n sur 6, phase, premier joueur), panneaux des joueurs (maison, emblème, Faveur, en main, éliminés), cortège sur le tapis bordeaux (défilement horizontal si trop long, bords de pile visibles, cases « Poser ici » aux bouts, cadre or sur mes piles possibles), ma main en bas (carte choisie soulevée), gazette à droite, bouton « Poser … ».
- [ ] **Step 1: Tests qui échouent**
```ts
it('à mon tour : choisir une carte puis « Poser ici » envoie poser {card, where:{k:"droite"}}', ...);
it('mes piles sont proposées dès la manche 2 seulement', ...);
it('un invité masqué d un autre s affiche en dos, sans nom', ...);
it('pseudos par textContent ; maisons avec emblème et aria-label', ...);
```
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(masques): interface du placement`

### Task 4: Interface — résolution, cibles, fin ; empaquetage

**Files:** Modify `ui/main.ts`, `ui/style.css`, `ui/main.test.ts`, `plugins-src/masques/thumbnail.svg`

Écran (reproduire `MasquesResolution.dc.html`) : halo or sur la carte en cours, cartes résolues estompées, panneau « Ton X, masqué » (Laisser masqué +1 / Démasquer avec le gain annoncé), choix de cible (cartes visables cerclées d'or, autres estompées ; Décret : carte puis emplacement), attente « X décide… » pour les autres, écran de fin (classement, Faveur, départage). Vignette originale : masques et chandelier sur velours.
- [ ] **Step 1: Tests qui échouent**
```ts
it('mon invité masqué en cours : Démasquer envoie masque {garder:false}', ...);
it('choix de cible : seules les options sont cliquables ; clic envoie cible {choice}', ...);
it('Décret : choisir la carte puis l emplacement', ...);
it('fin : classement avec les pseudos', ...);
it('gazette en aria-live', ...);
```
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** `corepack pnpm test && corepack pnpm typecheck && corepack pnpm lint && corepack pnpm build && corepack pnpm pack:games` → vert, `dist/games/masques-1.0.0.zip` présent.
- [ ] **Step 5: Commit** `feat(masques): résolution, cibles, fin et empaquetage`
