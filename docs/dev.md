# Lancer La Croisée en local

1. `corepack pnpm install && corepack pnpm build` (compile moteur, SDK, serveur et site).
2. Empaqueter un jeu dans la boîte de dépôt :
   `node packages/sdk/dist/cli/index.js pack packages/sdk/test/fixtures/tictactoe --out ./data/inbox`
3. Démarrer le serveur (il sert aussi le site, `packages/web/dist`) :
   `ADMIN_TOKEN=<32 caractères ou plus> ALLOWED_ORIGINS=http://localhost:3000 DATA_DIR=./data PORT=3000 node packages/server/dist/cli.js`
4. Ouvrir http://localhost:3000 — `/admin` pour installer d'autres zips avec `ADMIN_TOKEN`.

Développement du site avec rechargement à chaud : garder le serveur de l'étape 3 lancé, puis
`corepack pnpm --filter @webgames/web dev` et ouvrir l'URL affichée par Vite (il relaie `/api`, `/plugins`, `/ws` vers le port 3000 ;
ajouter son origine, p. ex. `http://localhost:5173`, à `ALLOWED_ORIGINS`).

Options : `TRUST_PROXY=1` derrière un proxy de confiance (limite admin sur le dernier `X-Forwarded-For`) ; `BUNDLED_PLUGINS_DIR=<dossier>` installe ses `*.zip` au démarrage (lecture seule).

Vérifications : `corepack pnpm test && corepack pnpm typecheck && corepack pnpm lint`.
