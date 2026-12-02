# WebGames — moteur de jeux de société multijoueur à plugins

## Contexte
Toi et tes potes voulez jouer à distance à des jeux de société (Uno, Codenames…) sur ton site.
Il faut une **plateforme** générique : chaque jeu est un **plugin `.zip`** (code + manifeste) installé sur le site,
strictement indépendant du code du moteur. Les jeux seront écrits par Claude → contrat simple, typé, testable.
Hébergement : ton serveur Debian, un conteneur Docker derrière ton reverse proxy.

**Objectifs** : tous les jeux de société (tour par tour, phases, actions simultanées/votes, infos cachées) ;
jeux installables/mis à jour sans toucher ni redéployer le moteur ; multijoueur en ligne via code de salon + pseudo ;
parties qui survivent aux redémarrages ; architecture SOLID, sûre, évolutive.
**Objectif secondaire** : données exploitables pour entraîner plus tard une IA par jeu (journaux rejouables, simulation, export).
**Non-objectifs v1** : temps réel (action), comptes joueurs, spectateurs, chat, entraîner/brancher des IA, timers, marketplace public.
**Anti-objectifs** : un plugin qui peut lire/écrire hors de son périmètre, voir l'état complet côté client, ou faire
planter le serveur ; un moteur qui importe le code d'un jeu ; client qui fait foi.

## Approches considérées
1. **Moteur maison TypeScript** — choisi : API taillée pour « écrire un jeu facilement », contrôle total.
2. boardgame.io — peu actif, modèle imposé. 3. Colyseus — orienté temps réel. Écartés.
Langage : TypeScript partout (perf non limitante pour du tour par tour).
Plugins : **zip chargés à l'exécution** (demande explicite) plutôt que jeux compilés dans le monorepo.

## Stack (mes choix)
Node 24 LTS · pnpm workspaces · TypeScript strict · `ws` · `zod` · Vite + React (site) · Vitest ·
esbuild (bundle des plugins) · SQLite via `node:sqlite` (repli `better-sqlite3`) · `yauzl` (lecture zip en flux).

## Anatomie d'un plugin
```
uno-1.2.0.zip
├─ manifest.json        métadonnées + points d'entrée (validé par schéma zod)
├─ server/rules.js      règles, UN seul fichier ESM bundlé, aucun import externe
├─ client/index.html    UI (n'importe quel framework), + assets bundlés
├─ client/assets/…
└─ thumbnail.webp       vignette du catalogue
```
```json
{
  "id": "uno", "name": "Uno", "version": "1.2.0",
  "engineApi": "^1.0.0",
  "players": { "min": 2, "max": 10 }, "durationMinutes": 20,
  "description": "…", "tags": ["cartes"],
  "entry": { "rules": "server/rules.js", "ui": "client/index.html" },
  "thumbnail": "thumbnail.webp"
}
```
- **`engineApi`** (semver) : le moteur refuse un plugin incompatible au lieu de casser en pleine partie.
- Le toolkit (deck, grille…) est **bundlé dans le plugin** → le moteur peut évoluer sans casser les jeux existants.

## Contrat des règles (`server/rules.js`, inchangé dans l'esprit)
```ts
import { defineGame } from '@webgames/sdk';
export default defineGame({
  setup: ({ players, random }) => state,
  actions: {
    play: { schema: z.object({ cardId: z.string() }),
            apply: (draft, payload, ctx) => { /* muter draft ou ctx.invalid('raison') */ } },
  },
  // ctx.activePlayers : qui peut agir (1 = tour classique, plusieurs = simultané/vote)
  playerView: (state, playerId) => view,
  endIf: (state) => ({ winners, scores? }) | undefined,
  legalActions?: (state, playerId) => [{ name, payload }],  // optionnel ; requis pour bots/IA/simulate
});
```
`apply` travaille sur une copie ; hasard uniquement via `ctx.random` (graine serveur) → rejouable et testable.
**Déterminisme garanti** : dans le bac à sable, `Math.random` et `Date.now` sont neutralisés (lèvent une erreur) ;
même graine + mêmes actions + même version = même partie, bit pour bit.

## Contrat de l'UI (`client/index.html`)
L'UI tourne dans une **iframe sandboxée** (`sandbox="allow-scripts"`, sans `allow-same-origin`, CSP stricte)
et ne parle qu'à la page hôte via `postMessage`, encapsulé par le SDK :
```ts
import { connect } from '@webgames/sdk/client';
const game = connect();                 // handshake avec la page hôte
game.onView((view, me) => render(view)); // reçoit SA vue filtrée
game.act('play', { cardId });            // envoie une action
```
L'iframe n'a ni accès au WebSocket, ni aux cookies/jetons, ni au DOM du site : la page hôte relaie.
Helper React optionnel (`useGame()`) dans le SDK, mais rien n'oblige à React.

## Exécution sûre des règles (serveur)
Le code des plugins ne tourne **jamais** dans le processus principal :
- Un **processus enfant par plugin-version** (pool), lancé avec le modèle de permissions de Node
  (`--permission`, lecture seule de son dossier, pas de fs en écriture, pas de child_process/worker/addons).
- Communication par IPC : `setup`, `apply`, `playerView`, `endIf` → données JSON uniquement.
- **Timeout par appel** et **limite mémoire** (`--max-old-space-size`) ; un plugin qui boucle ou crash est tué,
  relancé, la partie reçoit une erreur propre, le serveur continue.
- À valider en implémentation : si le modèle de permissions ne couvre pas le réseau dans la version de Node retenue,
  passer à `isolated-vm` (isolats V8). ponytail: un processus par plugin-version, pool si beaucoup de jeux.

## Cycle de vie d'un plugin
1. **Créer** (Claude) : `pnpm create-game uno` → squelette depuis un template ; `pnpm test` avec le harnais.
2. **Empaqueter** : `webgames pack` (CLI du SDK) → typecheck, tests, bundle esbuild, validation du manifeste, `.zip`.
3. **Installer** : page admin `/admin` (protégée par `ADMIN_TOKEN` en variable d'env) → upload du zip.
   Alternative : déposer le zip dans `data/plugins/inbox/`, scanné au démarrage.
4. **Validation à l'installation** : taille max du zip et décompressée (anti zip-bomb), chemins normalisés
   (anti zip-slip), extensions autorisées, manifeste valide, `engineApi` compatible, `id` conforme `[a-z0-9-]`,
   chargement test des règles dans le bac à sable (exports présents, `setup` s'exécute).
5. **Extraction** dans `data/plugins/<id>/<version>/` + hash SHA-256 enregistré. Activation **à chaud** : le catalogue
   se met à jour sans redémarrage.
6. **Mise à jour** = nouvelle version installée à côté. Les parties en cours **gardent leur version** jusqu'à la fin ;
   les nouvelles parties prennent la dernière. Les anciennes versions sont **archivées, jamais supprimées**
   (désactivées pour les nouvelles parties) : indispensable pour rejouer les journaux.
   → règle proprement le problème des règles qui changent en cours de partie (plus besoin de migrations en v1).
7. **Désactiver / supprimer** depuis l'admin.

## Structure du dépôt
```
webgames/
├─ packages/
│  ├─ engine/    pur : réducteur, tours/activePlayers, RNG à graine, contrat engineApi
│  ├─ sdk/       ce qu'un plugin importe : defineGame, types, toolkit (deck, grille, dés, équipes, vote),
│  │             client (connect/useGame), testing (harnais N joueurs), CLI (create-game, pack)
│  ├─ server/
│  │  ├─ plugins/    installer (validation zip), registry (versions actives), sandbox (processus enfants)
│  │  ├─ rooms/      cycle de vie salon
│  │  ├─ transport/  WebSocket, validation zod, limites taille/débit, protocole versionné
│  │  └─ store/      RoomStore (interface) · sqlite.ts (prod) · memory.ts (tests)
│  └─ web/       catalogue, lobby, page de jeu (hôte de l'iframe), page admin
├─ plugins-src/  sources des jeux (uno/, codenames/), chacun autonome, ne dépend que de @webgames/sdk
├─ Dockerfile · docker-compose.yml (volume ./data → webgames.db + plugins/)
```
Règle de dépendance : **rien dans `packages/` n'importe `plugins-src/`**. Les plugins ne dépendent que de `sdk`.
(`plugins-src/` pourra devenir un dépôt séparé sans rien changer.)

## Flux d'une action
UI iframe `act()` → postMessage → page hôte → WS `{v, type:'action', room, name, payload}` →
serveur : jeton ? débit ? joueur actif ? → sandbox du plugin : validation schéma + `apply` + `endIf` →
transaction SQLite (append action + save état) → sandbox `playerView` pour chaque joueur → envoi de SA vue →
page hôte → postMessage → UI.

## Base de données (SQLite, volume Docker)
| table | contenu |
|---|---|
| `plugins` | id, version, manifeste JSON, hash SHA-256, statut (actif/désactivé), installed_at |
| `rooms` | code, plugin id + **version épinglée**, statut, état JSON, graine, created/updated_at |
| `players` | room, siège, pseudo, hash du jeton de session |
| `actions` | room, seq, joueur, nom, payload, date |
- Écriture atomique action + état ; rechargement des salons actifs au démarrage.
- Purge des **seules parties abandonnées** (non terminées, inactives > N jours). Les parties terminées sont gardées
  (données d'entraînement). Requêtes paramétrées uniquement.
- `rooms` stocke aussi le résultat final (`winners`, `scores`) et la source (`human` | `simulated`).

## Données pour l'IA
- **Rejeu** : graine + version de plugin + journal → reconstitution de chaque état et de chaque vue joueur.
- **`webgames simulate <plugin.zip> --games N --bots random --out dir/`** (CLI du SDK) : exécute les règles sans serveur,
  bots aléatoires via `legalActions`, écrit au même format que l'export. Bots heuristiques fournis par le plugin plus tard.
- **`webgames export --plugin uno --out uno.jsonl`** (CLI serveur, dans le conteneur) : une ligne par partie terminée
  `{plugin, version, seed, players(anonymisés: siège), actions[], result, source}`.
- Un outil Python/autre peut rejouer via `webgames replay` (JSONL enrichi de `state`, `view`, `legalActions` à chaque pas)
  → pas besoin de réimplémenter les règles hors TypeScript.
- Hors v1 : l'entraînement lui-même, et brancher un modèle entraîné comme joueur.

## Sécurité (récapitulatif)
Serveur autoritaire · règles des plugins en processus isolé avec permissions minimales, timeout, limite mémoire ·
UI des plugins en iframe sandboxée sans accès aux jetons · validation zip (taille, zip-slip, extensions, manifeste) ·
admin protégé par jeton + rate limit · infos cachées filtrées avant envoi · RNG serveur · validation zod de tout message ·
codes de salon non devinables · jetons hachés · WSS via reverse proxy · CSP.

## Direction artistique
Demande : **friendly, épurée, peu chargée, moderne**.
- **Typo** : une sans-serif arrondie et chaleureuse (ex. Outfit ou Nunito), 2 graisses max, auto-hébergée.
- **Formes** : coins bien arrondis (12–16 px), ombres très douces, beaucoup d'espace blanc.
- **Couleurs** : fond neutre clair (ou sombre en mode dark), un accent principal vif mais doux + 3–4 couleurs
  de jeu saturées réservées aux éléments de jeu (cartes, équipes). Contraste AA minimum.
- **Mouvement** : micro-animations courtes (carte jouée, tour qui change), désactivées si `prefers-reduced-motion`.
- **Mode clair/sombre** suivant le système.
- **Cohérence plugins** : le SDK fournit `theme.css` (variables CSS : couleurs, rayons, espacements, typo) et
  quelques composants de base (bouton, carte, badge joueur, toast). La page hôte envoie le mode clair/sombre
  à l'iframe au handshake. Un plugin peut s'en écarter, mais le template `create-game` part de ce thème.
- **Catalogue** :
```
  WebGames                                   ☾
  ┌──────────┐ ┌──────────┐ ┌──────────┐
  │ [vignette]│ │ [vignette]│ │ [vignette]│
  │ Uno       │ │ Codenames │ │ …         │
  │ 2–10 · 20m│ │ 4–8 · 15m │ │           │
  └──────────┘ └──────────┘ └──────────┘
        [ Rejoindre avec un code : ____ ]
```
- Pendant l'implémentation de `web`, maquettes à valider avant de figer le thème.

## Étapes d'implémentation
1. Monorepo, TS strict, lint, Vitest, CI de base.
2. `engine` + tests (tours, activePlayers, invalidité, RNG, playerView).
3. `sdk` : defineGame, toolkit (seulement ce qu'Uno/Codenames utilisent), harnais de test, client `connect()`.
4. CLI `create-game` + `pack` + `simulate` + `replay` + schéma du manifeste.
5. `server/plugins` : installer + validation, registry versionné, sandbox processus enfant.
6. `server` : RoomStore (memory puis sqlite), rooms, transport, sécurité.
7. `web` : catalogue, lobby, hôte iframe, admin upload.
8. Plugin **Uno** (règles + tests + UI) → pack → install via admin.
9. Plugin **Codenames** → valide équipes, rôles, infos cachées, tours multi-actions.
10. Commande `export` côté serveur.
11. Docker + compose + `docs/creer-un-jeu.md` (guide pour Claude : template, contrat, legalActions, tests, pack, simulate).

## Vérification
- `pnpm test` / `pnpm typecheck` : moteur, sdk, serveur, et chaque plugin via le harnais.
- Tests installer : zip-slip, zip-bomb, manifeste invalide, `engineApi` incompatible → refusés.
- Tests sandbox : plugin qui boucle à l'infini / alloue trop / tente `fs.writeFile` → tué, erreur propre, serveur vivant.
- Intégration : 2 clients WS jouent une partie ; aucun ne reçoit la main de l'autre.
- Installer Uno v1.1 pendant une partie en v1.0 → la partie continue en v1.0, nouvelle partie en v1.1.
- Redémarrage du conteneur en pleine partie → reconnexion, reprise.
- **Rejeu** : pour chaque plugin, simuler 1 000 parties, rejouer chaque journal → état final identique.
  Plugin utilisant `Math.random` → erreur dans le bac à sable.
- `simulate` sur Uno et Codenames : chaque action jouée appartient à `legalActions`, toutes les parties se terminent.
- `export` : JSONL valide, sans pseudo, uniquement parties terminées.
- Partie réelle dans 2 navigateurs (Uno puis Codenames) via `docker compose up`.

## Laissé au constructeur
Design visuel, format exact des messages, durée de purge, limites chiffrées (taille zip, timeout, mémoire),
règles maison du Uno.
