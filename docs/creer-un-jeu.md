# Créer un jeu pour La Croisée

Un jeu = un plugin zip : des règles (`src/rules.ts`, exécutées côté serveur dans un bac à sable) et une UI (`ui/`, dans une iframe).
Exemples relus : `plugins-src/ricochet` (cartes) et `plugins-src/murmures` (équipes, informations cachées).
Déploiement : [deploiement.md](deploiement.md). Lancer le site en local : [dev.md](dev.md).

## 1. Créer
```
corepack pnpm build
node packages/sdk/dist/cli/index.js create-game mon-jeu --name "Mon jeu"
```
Le jeu apparaît dans `plugins-src/mon-jeu` (`--dir` pour changer). L'id suit `^[a-z0-9-]{1,40}$`. Le modèle est un jeu de compteur
(premier à 3 points) déjà testé, simulable et empaquetable : remplace-le pas à pas, les tests restent verts.

## 2. Anatomie
- `manifest.json` : `id`, `name` (1 à 60 car.), `version` (semver exact), `engineApi` (`^1.0.0`), `players` `{min,max}` (1 à 100),
  `durationMinutes` (1 à 600), `description` (500 car. max), `tags` (10 max, `[a-z0-9-]`, 20 car. max), `thumbnail` (`.svg`, `.png` ou `.webp`).
  `entry` reste `{ "rules": "server/rules.js", "ui": "client/index.html" }`. Tout champ inconnu est refusé.
- `src/rules.ts` : le moteur du jeu (export par défaut de `defineGame`). Tests à côté : `rules.test.ts`, `simulation.test.ts`.
- `ui/` : `index.html`, `main.ts` (ou `.tsx`), CSS éventuel. Les images et polices importées sont embarquées par `pack`.

## 3. Contrat des règles
```ts
export default defineGame({
  setup: (ctx): State => ({ scores: Object.fromEntries(ctx.players.map((p) => [p, 0])) }),
  actions: { score: { schema: z.object({}), apply(s, _payload, ctx) { /* ... */ } } },
  playerView: (s, player) => s,
  endIf: (s) => (/* fini */ false ? { winners: ['0'] } : undefined),
  legalActions: (s, player) => [{ name: 'score', payload: {} }],
});
```
- `setup(ctx)` : état initial. `ctx.players` = sièges `"0".."n-1"`, `ctx.random` = aléa du moteur (seedé, rejouable).
- `actions` : un schéma `z` (zod) valide le payload, `apply(state, payload, ctx)` **mute** l'état (brouillon).
  `ctx.invalid("raison")` refuse le coup (rien n'est modifié). `ctx.setActive([...])` désigne qui peut jouer ensuite,
  `ctx.nextPlayer(p, step?)` donne le joueur suivant.
- `playerView(state, player)` : **tout ce qu'un joueur a le droit de voir, et rien d'autre**. Mains adverses, ordre de la pioche,
  rôles secrets : retire-les. C'est la seule chose que les clients reçoivent (voir `counts` dans Ricochet).
- `endIf(state)` : `{ winners, scores? }` quand la partie est finie, sinon `undefined`. Appelé après chaque action.
- `legalActions(state, player)` : **exhaustif** : tous les coups jouables maintenant par ce joueur, sous forme `{ name, payload }`.
  Il alimente `simulate`, les bots et le rejeu, et doit rester synchronisé avec `apply`.

## 4. Interdits du bac à sable
- Pas de `Math.random`, `Date.now` ni `new Date()` : utilise `ctx.random` (`int(n)`, `pick(items)`, `shuffle`) et passe le temps dans les actions.
- Pas de timers, `crypto`, `performance`, `fetch`, `process` : seuls les globaux JS standard existent.
  `console` est présent mais muet.
- L'état est du **JSON pur** : pas de `Map`/`Set`, de classes, de `undefined` dans les tableaux, de fonctions. `createTestMatch` le vérifie.
- Un `defineGame<S>` avec type explicite désactive l'inférence des payloads (`apply` reçoit alors `any`). Laisse l'inférence faire, ou type les payloads toi-même.

## 5. UI
```ts
import '@webgames/sdk/theme.css';
import { connect, type GameClient } from '@webgames/sdk/client';

export function mount(root: HTMLElement, client: GameClient<View>): void {
  client.onView((pv, me) => { /* pv.view, pv.active, pv.result */ });
  client.onError((e) => { /* afficher e.message dans un .wg-toast (raison de ctx.invalid ; message générique pour les autres refus) */ });
}
const app = typeof document === 'undefined' ? null : document.getElementById('app');
if (app) mount(app, connect<View>());
```
- `mount(root, client)` rend l'UI testable sans iframe (voir `plugins-src/ricochet/ui/main.test.ts`) ; la garde `#app` évite d'exécuter `connect()` en test.
- `client.onView(cb)` reçoit la vue du joueur et `me` ; `client.act(name, payload)` envoie un coup ; `client.nameOf(id)` donne le pseudo
  (jamais « Joueur 1 » écrit en dur) ; `client.players` liste les joueurs.
- Construis le DOM avec `textContent`, jamais `innerHTML` avec des données de jeu (pseudos compris).
- `theme.css` : variables `--wg-bg`, `--wg-surface`, `--wg-text`, `--wg-muted`, `--wg-accent`, `--wg-danger`, `--wg-space-*`, `--wg-radius`,
  `--wg-game-1..4` (couleurs de sièges) ; classes `wg-btn`, `wg-btn--ghost`, `wg-card`, `wg-badge`, `wg-toast`, `wg-sr-only`.
  Clair et sombre sont automatiques (l'hôte fixe `data-theme`) : n'utilise que les variables, pas de couleurs en dur.
- L'iframe n'a pas `allow-forms` : l'envoi d'un formulaire (clic, Entrée) ne fait rien. Utilise des `<button type="button">` avec `click` et un `keydown` Entrée, jamais `<form method="dialog">`.
- Accessibilité : vrais `<button>`, `aria-label` sur les icônes, `aria-live` pour l'état de la partie, `role="alert"` sur les erreurs,
  contraste suffisant (`--wg-game-ink` sur les couleurs de siège), pas d'information portée par la couleur seule.

## 6. Tester
```ts
const m = createTestMatch(game, { players: 2 });
m.act('0', 'score', {});                    // lève si le coup est refusé
expect(m.tryAct('1', 'score', {}).ok).toBe(true);
m.view('0'); m.state; m.result; m.active;
```
- `createTestMatch` (`@webgames/sdk/testing`) : règles unitaires, fabrique d'états forcés en mutant `m.state`.
- Simulation (`plugins-src/murmures/src/simulation.test.ts`) : `[...simulate(game, { plugin, games: 1000, players, seed })]` avec le bot
  aléatoire, puis `replaySteps` et `replay` pour vérifier que `legalActions` contient chaque coup joué et que le rejeu redonne le même résultat.
- **Leçon de Ricochet** : si « piocher » ou « passer » est toujours légal, les parties aléatoires deviennent très longues (`MAX_STEPS`,
  10 000 coups). Garde les coups légaux sans effet rares, ou fournis un bot « empressé » en test (`bot` de `simulate`, qui préfère jouer à piocher).
- En ligne de commande : `webgames simulate <dossier> --games 1000 --players 4 --seed x --out parties.jsonl`.
- `pack` lance `tsc --noEmit` et `vitest` avant d'empaqueter : un jeu qui ne passe pas ses tests ne se package pas.

## 7. Empaqueter et installer
```
node packages/sdk/dist/cli/index.js pack plugins-src/mon-jeu --out ./data/inbox
```
- `pack` produit `mon-jeu-<version>.zip`. Déposé dans `data/inbox` (boîte de dépôt), il est installé par le serveur ; sinon, envoie-le par la page `/admin`
  (avec `ADMIN_TOKEN`, voir [dev.md](dev.md)).
- **Mise à jour** : monte `version` dans `manifest.json` et réinstalle le zip. Les parties en cours gardent la version avec laquelle elles ont commencé.

## 8. Données pour l'IA
- `simulate` : parties simulées, une ligne JSON par partie (`source: "simulated"`, graine, actions, résultat).
- `replay <dossier> parties.jsonl [--out pas.jsonl] [--force]` : rejoue chaque coup et sort l'état, les vues et les coups légaux avant chaque action.
  Refuse les parties d'une autre version du jeu, sauf `--force`.
- `export` (serveur) : les parties humaines jouées, même format (`source: "human"`) :
  `node packages/server/dist/cli.js export --plugin mon-jeu --out parties.jsonl` ; sous Docker, voir [deploiement.md](deploiement.md#7-export-pour-lia).

## 9. Limites v1
- `legalActions` est obligatoire pour `simulate` et les bots (sans lui : `NO_LEGAL_ACTIONS_FN`) ; `replay` fonctionne sans, mais les coups légaux de chaque pas sont alors vides.
- Pas de départ de joueur en cours de partie : prévois la partie comme un tout.
- Deux onglets d'un même navigateur partagent la même session : pour tester à plusieurs, utilise des navigateurs ou profils différents.
- Pas de timers : ni côté règles (pas de temps réel), ni de chrono de tour imposé par la plateforme.
- Les bots de simulation sont omniscients (ils reçoivent l'état complet) : ne mesure pas le niveau d'un jeu à information cachée avec eux.
