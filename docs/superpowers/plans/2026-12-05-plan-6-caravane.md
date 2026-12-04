# Caravane Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ajouter à La Croisée « Caravane », jeu de plis coopératif de 2 à 5 joueurs avec une campagne de 50 étapes, règles appliquées par le jeu, interface d'après le canevas validé.

**Architecture:** Plugin `plugins-src/caravane`, même structure que Cordée. Logique pure dans `src/core.ts` (donne, pli, contrats, sceaux, règles spéciales, lanterne), les 50 étapes en données dans `src/missions.ts`, la campagne dans un salon dans `src/rules.ts` (`defineGame`). UI vanilla TS dans `ui/`, scène fixe 1366×768 mise à l'échelle comme Cordée (`--s`).

**Tech Stack:** TypeScript, `@webgames/sdk` (defineGame, zod, testing, simulate), vitest + jsdom, esbuild via `webgames pack`.

**Spec:** `docs/superpowers/specs/2026-12-05-caravane-design.md` · **Maquettes :** https://claude.ai/artifact/HF127gyHbB13R1Jn324PFY

## Global Constraints

- Manifest : id `caravane`, nom « Caravane », `players {min:2,max:5}`, `durationMinutes 30`, `engineApi ^1.0.0`, version `1.0.0`, tags `["cooperatif","cartes","plis"]`, description « Jeu de plis coopératif : livrez chacun vos marchandises en remportant les bons plis, en ne vous parlant qu'à la lueur des lanternes. »
- Cartes : marchandises `safran`, `indigo`, `the`, `sel` × 1–9 ; `etoile` × 1–4. Atout = `etoile`.
- Donne : 2 j → 13/13 + fantôme 7 piles de 2 ; 3 j → 14/13/13 (premier servi = 14) ; 4 j → 10 ; 5 j → 8. Nombre de plis = 13 / 13 / 10 / 8.
- Sièges = ordre de `ctx.players` (sens horaire) ; à 2 j, `'fantome'` est le 3e siège.
- Bac à sable : pas de `Math.random`, `Date`, timers ; état JSON pur (tableaux et objets, pas de `Map`/`Set`/`undefined` dans les tableaux).
- Imports relatifs avec l'extension `.ts` (`allowImportingTsExtensions`).
- UI : règles de `docs/creer-un-jeu.md` §5 (`textContent`, `type="button"`, `aria-live`, refus en `.wg-toast role="alert"`) ; marchandise jamais par la couleur seule (symbole : pistil, goutte, feuille, cristal, étoile) ; voyageurs par forme ▲ ● ■ ◆ ★.
- DA : palette, typo (Rozha One titres/chiffres, Outfit texte), composants Carte/Contrat/Sceau/Lanterne exactement comme le canevas. Polices en woff2 dans `ui/fonts/` (CSP du bac à sable : aucune police distante).
- Textes affichés en français, vocabulaire de la spec (étape, contrat, sceau, lanterne, feu de détresse, voyageur souffrant, voyageur fantôme, chef de caravane).

## Review Focus

1. **Fuite d'information** : la vue ne contient jamais la main d'un autre, les cartes cachées des piles du fantôme, ni la carte choisie par un autre pour le feu de détresse ; les messages de refus non plus. Test : Task 5.
2. **Fournir avec le fantôme** : l'obligation de fournir du fantôme ne porte que sur ses cartes visibles ; une carte cachée de la bonne couleur n'oblige à rien. Test : Task 1.
3. **Plusieurs livraisons dans un pli** : 1 et 2 dans le même pli → échec ; un contrat sans sceau livré dans le même pli que le 1 → pas d'échec (il n'est pas livré *avant* le 1). Test : Task 3.
4. **Réussite retardée** : tous les contrats livrés mais `chacunUnPli` / `premierEtDernier` / `chefExactement` pas encore satisfaits → la partie continue, puis réussit ou échoue au bon pli. Test : Task 3.
5. **Fenêtre de lanterne** : la première carte du pli la ferme ; une lanterne envoyée après est refusée ; le joueur qui entame n'attend pas les autres. Test : Task 5.

---

### Task 1: Squelette du plugin, cartes, donne et pli

**Files:**
- Create: `plugins-src/caravane/` via `create-game`, puis `src/core.ts`, `src/core.test.ts`
- Modify: `plugins-src/caravane/manifest.json`, `tsconfig.json` (comme Cordée : `allowImportingTsExtensions`, `include ["src"]`), `package.json` racine (`typecheck` + `tsc -p plugins-src/caravane`, `pack:games` + `pack plugins-src/caravane --out dist/games`)

**Interfaces — Produces (`src/core.ts`) :**
```ts
export type Suit = 'safran' | 'indigo' | 'the' | 'sel' | 'etoile';
export interface Card { s: Suit; v: number }
export type Seat = PlayerId | 'fantome';
export interface Pile { top: Card | null; under: Card | null } // under jamais envoyé aux joueurs
export interface Play { seat: Seat; card: Card }
export const sameCard: (a: Card, b: Card) => boolean;
export const suitName: (s: Suit) => string;            // 'Safran' | 'Indigo' | 'Thé' | 'Sel' | 'Étoile'
export const cardName: (c: Card) => string;            // 'Indigo 9', 'Étoile 4'
export function deck(): Card[];                         // 40 cartes, ordre fixe
export function deal(players: PlayerId[], random: Random): {
  seats: Seat[]; hands: Record<string, Card[]>; piles: Pile[]; chef: PlayerId; tricks: number;
};                                                      // hands sans 'fantome' ; piles = [] sauf à 2 j
export const visible: (piles: Pile[]) => Card[];        // tops non nuls
export function playable(hand: Card[], led: Suit | null): Card[];      // led null = entame
export function trickWinner(plays: Play[]): number;     // index dans plays
export function playFromPiles(piles: Pile[], card: Card): void;       // retire le top, retourne under
```
(`PlayerId`, `Random` en `import type` depuis `@webgames/sdk`.)

- [ ] **Step 1: Scaffold** — `corepack pnpm build && node packages/sdk/dist/cli/index.js create-game caravane --name "Caravane" && corepack pnpm install`, puis manifest et scripts racine (Global Constraints). Expected : `corepack pnpm vitest run plugins-src/caravane` PASS (tests du modèle).
- [ ] **Step 2: Tests qui échouent** (`src/core.test.ts`) :
```ts
it('deck : 40 cartes uniques, 4 étoiles', ...);
it.each([[2, [13, 13], 7, 13], [3, [14, 13, 13], 0, 13], [4, [10, 10, 10, 10], 0, 10], [5, [8, 8, 8, 8, 8], 0, 8]])
  ('%i joueurs : mains, piles, plis', (n, tailles, nbPiles, plis) => { /* tailles dans l'ordre de service ; total 40 */ });
it('chef = détenteur de l Étoile 4 ; à 2 j si le fantôme l a, un humain', ...); // seeds qui couvrent les deux cas
it('playable : fournir obligatoire, sinon tout', () => {
  expect(playable([c('indigo', 2), c('sel', 4)], 'indigo')).toEqual([c('indigo', 2)]);
  expect(playable([c('sel', 4), c('etoile', 1)], 'indigo')).toHaveLength(2);
  expect(playable([c('etoile', 1), c('sel', 4)], 'etoile')).toEqual([c('etoile', 1)]);
});
it('trickWinner : étoile la plus forte, sinon plus forte de la couleur demandée ; défausse ne gagne jamais', () => {
  expect(trickWinner(p(['indigo', 6], ['indigo', 9], ['sel', 9]))).toBe(1);
  expect(trickWinner(p(['indigo', 6], ['etoile', 1], ['etoile', 3]))).toBe(2);
});
it('playFromPiles retourne la carte cachée', ...);
it('fantôme : playable(visible(piles), led) ignore les cartes cachées', ...); // Review Focus 2
```
- [ ] **Step 3:** Run `corepack pnpm vitest run plugins-src/caravane/src/core.test.ts` → FAIL.
- [ ] **Step 4:** Implémenter. Donne : `random.shuffle(deck())`, siège de départ `random.int(n)`, service carte par carte dans l'ordre des sièges ; à 2 j, 26 cartes aux humains puis 14 au fantôme (piles : `under` = cartes impaires, `top` = paires). Chef à 2 j si fantôme : `random.pick(players)`.
- [ ] **Step 5:** Run → PASS ; `corepack pnpm typecheck` → OK.
- [ ] **Step 6: Commit** `feat(caravane): squelette, donne et pli`

### Task 2: Les 50 étapes

**Files:** Create `src/missions.ts`, `src/missions.test.ts`

**Interfaces — Produces :**
```ts
export type Token = '1' | '2' | '3' | '4' | '5' | '›' | '››' | '›››' | '››››' | 'Ω';
export type Rule =
  | { k: 'souffrant' | 'ventDeSable' | 'chefDecide' | 'chacunUnPli' | 'chefAuPlusUn' | 'premierParEtoile'
       | 'chefSansRien' | 'equilibre' | 'premierEtDernier' | 'sansFeu' }
  | { k: 'silenceAvant' | 'aucuneLivraisonAvant' | 'chefExactement'; n: number }
  | { k: 'pasGagnant'; cards: Card[] };
export interface Mission { n: number; contracts: number; tokens: Token[]; rules: Rule[] }
export const MISSIONS: Mission[];                       // 50, n = 1..50
export const REGIONS: string[];                         // 5 noms de la spec
export const regionOf: (n: number) => string;
export function ruleLabel(r: Rule): string;              // phrases du canevas (Campagne.dc.html), ex. 'Aucune lanterne avant le 3e pli.'
```
- [ ] **Step 1: Tests qui échouent :** 50 étapes numérotées 1..50 ; `tokens.length ≤ contracts` partout ; table de contrôle de la spec pour 3, 6, 16 (`pasGagnant` = les quatre 9), 24, 32, 38 (Étoile 1 et 2), 45, 46, 50 (`sansFeu`, `ventDeSable`, tokens `['1','Ω']`) ; `ruleLabel` non vide pour chaque règle utilisée.
- [ ] **Step 2:** FAIL. **Step 3:** Recopier la campagne de la spec en données. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(caravane): les 50 étapes`

### Task 3: Contrats, sceaux et règles spéciales (fin de pli)

**Files:** Modify `src/core.ts`, `src/core.test.ts`

**Interfaces — Produces :**
```ts
export interface Contract { card: Card; token: Token | null; owner: Seat | null; doneAt: number | null } // doneAt = n° de pli (0-based)
export interface Trick { leader: Seat; plays: Play[]; winner: Seat | null }
export type Outcome = { status: 'continue' } | { status: 'win' } | { status: 'fail'; reason: string };
export interface Table {                                 // ce que la vérification lit
  seats: Seat[]; chef: PlayerId; contracts: Contract[]; tricks: Trick[]; // tricks terminés, le dernier vient de se finir
  totalTricks: number; souffrant: Seat | null; porteur: Seat | null;
}
export function settleTrick(t: Table, m: Mission): Outcome; // marque doneAt des contrats livrés dans le dernier pli, puis juge
```
Ordre de jugement dans `settleTrick` : (1) carte d'un contrat remportée par un autre que son propriétaire ; (2) sceaux ; (3) règles spéciales (`souffrant`, `chefSansRien`, `chefAuPlusUn`, `chefExactement` dépassé, `premierParEtoile` au pli 0, `pasGagnant`, `aucuneLivraisonAvant`, `premierEtDernier` au pli 0 et au dernier) ; (4) échec certain : `chacunUnPli` (sièges sans pli > plis restants), `chefExactement` (plis du chef + plis restants < n) ; (5) réussite si tous livrés et règles de plis satisfaites (`chacunUnPli` : tous ≥ 1 ; `chefExactement` : = n ; `premierEtDernier` : dernier pli joué) ; (6) sinon `continue`, ou `fail 'Plis épuisés'` si c'était le dernier pli. Raisons en français avec noms de cartes (`cardName`), jamais de carte cachée.

- [ ] **Step 1: Tests qui échouent** (helper `table(...)` qui construit des plis à la main) :
```ts
it('livraison : le propriétaire remporte le pli contenant sa carte, peu importe qui l a jouée', ...);
it('carte de contrat remportée par un autre → échec « Malo a remporté Thé 5, promis à Anouk »', ...);
it('cire : 2 livré avant 1 → échec ; 1 et 2 dans le même pli → échec', ...);
it('cire : contrat sans sceau livré dans le même pli que le 1 → pas d échec', ...); // Review Focus 3
it('cuivre : ›› avant › → échec ; un sans-sceau peut s intercaler', ...);
it('Ω : livré alors qu un autre reste → échec ; livré en dernier avec un autre au même pli → échec', ...);
it.each(['souffrant', 'chefSansRien', 'chefAuPlusUn', 'premierParEtoile', 'pasGagnant', 'aucuneLivraisonAvant', 'premierEtDernier'])
  ('%s violé → échec', ...);
it('chacunUnPli : tous livrés mais un siège sans pli → continue, puis win quand il en gagne un', ...); // Review Focus 4
it('chacunUnPli : plus assez de plis → échec certain', ...);
it('chefExactement 2 : win à 2, échec à 3, échec certain si inatteignable', ...);
it('premierEtDernier : tous livrés → continue jusqu au dernier pli', ...);
it('dernier pli sans réussite → « Plis épuisés »', ...);
```
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter `settleTrick`. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(caravane): contrats, sceaux et règles spéciales`

### Task 4: Lanterne et feu de détresse (validations pures)

**Files:** Modify `src/core.ts`, `src/core.test.ts`

**Interfaces — Produces :**
```ts
export type LanternPos = 'haut' | 'milieu' | 'bas';
export interface Lantern { card: Card; pos: LanternPos | null } // pos null = vent de sable
export function lanternOptions(hand: Card[], card: Card): LanternPos[]; // [] si étoile ; ['milieu'] si seule de sa couleur
export function lanternAllowed(m: Mission, nextTrick: number): boolean; // silenceAvant n : nextTrick + 1 >= n (pli 1-based)
export function passTargets(seats: PlayerId[], dir: 'gauche' | 'droite'): Record<PlayerId, PlayerId>; // qui reçoit de qui
```
- [ ] **Step 1: Tests qui échouent :** options haut/bas/milieu sur une main d'exemple (mêmes cartes que `Lanterne.dc.html`) ; étoile → [] ; `silenceAvant 3` : refus avant le 3e pli, accepté entre le 2e et le 3e ; `passTargets` à 2, 3 et 5 joueurs dans les deux sens.
- [ ] **Step 2–4:** FAIL → implémenter → PASS.
- [ ] **Step 5: Commit** `feat(caravane): lanterne et feu de détresse`

### Task 5: Règles de la campagne (`rules.ts`)

**Files:** Modify `src/rules.ts`, `src/rules.test.ts`, `src/simulation.test.ts` (remplacent le modèle)

**Interfaces — Consumes:** Tasks 1–4. **Produces :**
```ts
export type Phase = 'route' | 'designation' | 'repartition' | 'plis' | 'fin';
export interface State {
  phase: Phase; won: number[]; attempts: Record<string, number>; // clé = n° d'étape
  round: Round | null; ended: boolean; players: PlayerId[];
}
export interface View {
  phase: Phase; won: number[]; unlocked: number[]; attempts: Record<string, number>;
  mission: number | null; seats: Seat[]; chef: PlayerId | null; me: PlayerId;
  hand: Card[]; handCounts: Record<string, number>; fantome: { visible: Card[]; piles: number } | null;
  contracts: Contract[]; souffrant: Seat | null; porteur: Seat | null;
  draft: { turn: Seat | null; offer: number | null; answers: Record<PlayerId, boolean | null> } | null; // offer = index contrat proposé (chefDecide)
  trick: Trick | null; lastTrick: Trick | null; wins: Record<string, number>; trickNo: number; totalTricks: number;
  lanterns: Record<PlayerId, Lantern | 'disponible'>;
  distress: { dir: 'gauche' | 'droite'; accepted: PlayerId[]; chosen: PlayerId[]; done: boolean } | null; // chosen = qui a choisi, pas quoi
  canLantern: boolean; canDistress: boolean;
  log: string[]; outcome: Outcome | null;
}
```
Actions (zod) et phases :
- `partir { mission }` (route, étape débloquée = 1, ou n-1 ∈ won, ou ∈ won) : `attempts[n]++`, donne, contrats tirés (`random.shuffle` des 36), sceaux posés dans l'ordre du tirage → `designation` si `souffrant`/`premierEtDernier`, sinon `repartition`.
- `designer { role: 'souffrant' | 'porteur'; seat }` (chef ; souffrant ≠ chef).
- `prendre { contract }` (libre, à son tour ; le chef agit pour `'fantome'`) ; souffrant et (19) chef sautés.
- `proposer { contract }`, `repondre { oui }`, `attribuer { contract, seat }` (chefDecide ; le chef attribue seulement quand tous les humains non-chef ont répondu).
- `feu { dir }` / `accepter {}` / `refuser {}` / `ceder { card }` (feu : avant toute lanterne et toute carte, `sansFeu` interdit, une fois ; refus → `distress = null` ; échange quand tous ont cédé ; `attempts[n]++`).
- `lanterne { card, pos }` (fenêtre ouverte : pas de carte dans le pli courant ; `lanternAllowed` ; `pos` ∈ `lanternOptions`, ou `null` imposé en `ventDeSable`).
- `jouer { card, pourFantome? }` → `ctx.invalid('Tu dois fournir Indigo.')` si non jouable ; pli complet → `settleTrick` ; `continue` → gagnant entame ; sinon → `fin`.
- `continuer {}` (fin) : réussite → `won` ; → `route`. `terminer {}` (route) → `ended`.
- Actifs : `route`/`fin` tous ; `designation` chef ; `repartition` celui dont c'est le tour (chef pour le fantôme, chef + répondants en chefDecide) ; `plis` : celui qui doit jouer (chef pour le fantôme) **plus** les humains qui peuvent encore lever leur lanterne tant que le pli n'a pas commencé ; feu en cours : ceux qui n'ont pas répondu/cédé.
- `endIf` : `ended` → `{ winners: won.length === 50 ? players : [], scores: { [p]: won.length } }`.

- [ ] **Step 1: Tests qui échouent** (`createTestMatch(rules, { players })`, états forcés via `m.state`) :
```ts
it('seule l étape 1 est débloquée ; partir incrémente les tentatives', ...);
it('le chef choisit le premier contrat, puis sens horaire ; à 2 j le chef prend pour le fantôme', ...);
it('étape 19 : le chef est sauté à la répartition', ...);
it('décision du chef : proposer → réponses → attribuer ; attribuer avant toutes les réponses est refusé', ...);
it('jouer une carte qui ne fournit pas est refusé avec « Tu dois fournir … »', ...);
it('lanterne : position fausse refusée ; étoile refusée ; une seule par étape ; refusée après la 1re carte du pli', ...); // Review Focus 5
it('vent de sable : pos doit être null', ...);
it('feu : un refus annule ; accepté, échange dans le sens choisi, tentative +1 ; interdit étape 50 et après une lanterne', ...);
it('la vue ne contient ni mains adverses, ni cartes cachées du fantôme, ni cartes cédées des autres', () => {
  const v = JSON.stringify(m.view('0').view);
  for (const c of m.state.round!.hands['1']!) expect(v).not.toContain(JSON.stringify(c));
  for (const p of m.state.round!.piles) if (p.under) expect(v).not.toContain(JSON.stringify(p.under));
}); // Review Focus 1 (attention : une carte exposée par lanterne ou visible chez le fantôme est légitime ; construire l'état pour l'éviter)
it('réussite → étape suivante débloquée ; échec → raison dans outcome', ...);
it('legalActions = exactement les coups acceptés', ...); // 30 états d'une partie aléatoire, comme Cordée
```
`simulation.test.ts` : comme Cordée, 200 parties × 2/3/4/5 joueurs au bot aléatoire, terminées et rejouées à l'identique.
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** `corepack pnpm vitest run plugins-src/caravane` → PASS.
- [ ] **Step 5: Commit** `feat(caravane): règles de la campagne`

### Task 6: Interface — route, désignation, répartition, feu

**Files:** Create `ui/art.ts` (Carte, Contrat, Sceau, Lanterne en DOM/SVG), `ui/main.ts`, `ui/style.css`, `ui/fonts/rozha-one.woff2`, `ui/fonts/outfit.woff2`, `ui/main.test.ts` ; Modify `ui/index.html`

**Interfaces — Consumes:** `View`, `MISSIONS`, `REGIONS`, `ruleLabel`, `cardName`. **Produces :** `export function mount(root: HTMLElement, client: GameClient<View>): void` ; dans `art.ts` : `carte(c: Card | null, largeur: number, opts?: { lueur?: boolean }): HTMLElement` (null = dos), `contrat(k: Contract, nom: (s: Seat) => string): HTMLElement`, `sceau(t: Token, taille: number): HTMLElement`, `lanterneSvg(pos: LanternPos | null | 'utilisee'): SVGElement`.

Polices : télécharger Rozha One et Outfit (Google Fonts, licence OFL, sous-ensemble latin) **après accord de l'utilisateur**, déclarées en `@font-face` comme Cordée.

Écrans (reproduire `Campagne.dc.html`, `Repartition.dc.html`, `Cartes.dc.html`) :
- **route** : 50 étapes en serpentin sur 5 régions, panneau de détail (contrats, sceaux, règle, tentatives, feu autorisé/interdit), bouton « Partir » / « Rejouer cette étape », « Terminer la campagne » en deux clics.
- **désignation** : le chef choisit parmi les sièges (pastilles ▲●■◆★, fantôme « voyageur fantôme ») ; les autres voient « Le chef désigne… ».
- **répartition** : contrats ×1,6 sur le tapis, ordre de choix, main ; décision du chef : contrat proposé, boutons « Oui, je peux » / « Non », réponses affichées, puis le chef attribue.
- **feu de détresse** (sur répartition terminée et sur l'écran de pli avant la 1re carte) : proposer (sens gauche/droite), accepter/refuser, choisir la carte à céder (étoiles grisées), état « 2 sur 4 ont choisi ».

- [ ] **Step 1: Tests qui échouent** (jsdom, modèle `plugins-src/cordee/ui/main.test.ts`) :
```ts
it('route : seule l étape 1 est cliquable et Partir envoie partir {mission:1}', ...);
it('répartition : à mon tour, cliquer un contrat envoie prendre', ...);
it('décision du chef : un non-chef voit Oui/Non et envoie repondre', ...);
it('feu : céder une étoile est impossible (bouton désactivé)', ...);
it('les pseudos passent par textContent', ...); // '<img src=x>' littéral
it('chaque carte a un aria-label « Indigo 9 » et un symbole, pas seulement une couleur', ...);
```
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(caravane): interface route, répartition et feu`

### Task 7: Interface — plis, lanterne, fantôme, fins d'étape ; empaquetage

**Files:** Modify `ui/main.ts`, `ui/style.css`, `ui/main.test.ts`, `plugins-src/caravane/thumbnail.svg`

Écrans (reproduire `Pli.dc.html`, `Lanterne.dc.html`, `Reussite.dc.html`, `Echec.dc.html`) :
- **pli** : tapis central, cartes jouées devant chaque siège, « mène le pli » sur la carte gagnante provisoire ; sièges autour (3 à 5 positions : gauche, haut, droite, + haut-gauche/haut-droite à 5) avec pastille, nb de cartes, contrats, lanterne ou carte exposée ; main en bas, cartes non jouables à 45 % et désactivées ; bouton « Jouer » ; panneau droit : ordre des sceaux, journal, « Revoir le dernier pli ». À 2 j : le fantôme en siège haut, ses 7 piles (top visible, dos dessous), cliquables par le chef à son tour.
- **lanterne** : panneau de `Lanterne.dc.html` (choix de carte, positions vraies seulement, vent de sable), ouvert par « Lever la lanterne » quand `canLantern`.
- **fin** : réussite (contrats livrés, avec qui et à quel pli) ou échec (raison, contrats livrés x sur y, plis joués, prochaine tentative) ; « Étape n+1 » / « Retenter l'étape » / « Retour à la route » → `continuer`.
- Vignette originale : caravane de silhouettes sous une lanterne et des étoiles, aucune reprise d'un visuel existant.

- [ ] **Step 1: Tests qui échouent :**
```ts
it('pli : seules les cartes jouables sont actives ; Jouer envoie jouer {card}', ...);
it('fantôme : le chef clique une carte visible et envoie jouer {card, pourFantome:true}', ...);
it('lanterne : les positions fausses sont désactivées ; vent de sable masque les positions', ...);
it('fin : échec affiche la raison et Retenter envoie continuer', ...);
it('journal en aria-live', ...);
```
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** `corepack pnpm test && corepack pnpm typecheck && corepack pnpm lint && corepack pnpm build && corepack pnpm pack:games` → vert, `dist/games/caravane-1.0.0.zip` présent.
- [ ] **Step 5: Vérification réelle** : serveur local (`docs/dev.md`, deux origines comme pour Cordée), partie à 2 (fantôme) puis à 3 : étape 1 jouée jusqu'à la fin, une lanterne, un feu de détresse.
- [ ] **Step 6: Commit** `feat(caravane): interface des plis et empaquetage`
