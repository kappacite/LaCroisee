# Déployer La Croisée (Debian + Docker + nginx)

## 1. Prérequis
Debian avec Docker Engine et le plugin `docker compose`, nginx en reverse proxy (TLS, p. ex. certbot), un nom de domaine.
`git clone` du dépôt sur le serveur, puis `mkdir data && sudo chown -R 1000:1000 data` : le conteneur tourne en utilisateur `node` (uid 1000) et doit pouvoir écrire dans `./data`.

## 2. Fichier `.env`
`cp .env.example .env`, puis :
- `ADMIN_TOKEN=` la sortie de `openssl rand -base64 48` ;
- `ALLOWED_ORIGINS=https://<domaine>`.

## 3. Démarrer
`docker compose up -d --build` : le service écoute sur le port 3000 de toutes les interfaces (réseau local). Docker contourne `ufw` : si le serveur a une IP publique, bloquez le 3000 dans la chaîne `DOCKER-USER` ou au routeur. Pour le réserver au nginx local, remettez `127.0.0.1:3000:3000` dans `docker-compose.yml`. Tous les jeux de `plugins-src/` sont installés au démarrage ; un jeu supprimé depuis `/admin` ne revient pas au redémarrage.
L'image fixe `TRUST_PROXY=1` : gardez toujours le binding `127.0.0.1` derrière le proxy ; sans proxy (conteneur exposé directement), mettez `TRUST_PROXY=0`, sinon un `X-Forwarded-For` forgé contourne la limite de débit admin.

## 4. nginx
À placer dans `/etc/nginx/conf.d/la-croisee.conf` (contexte `http`, requis par `limit_req_zone`).
```nginx
limit_req_zone $binary_remote_addr zone=lc_api:10m rate=10r/s;
limit_conn_zone $binary_remote_addr zone=lc_conn:10m;

server {
    listen 443 ssl;
    server_name <domaine>;
    # ssl_certificate / ssl_certificate_key : voir certbot
    client_max_body_size 10m;
    limit_conn lc_conn 20;

    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;

    location /api/ {
        limit_req zone=lc_api burst=20 nodelay;
        proxy_pass http://127.0.0.1:3000;
    }
    location /ws {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        # un proxy_set_header ici annule ceux du bloc server : on les répète
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 1h;
    }
    location / {
        proxy_pass http://127.0.0.1:3000;
    }
}
```

## 5. Mise à jour
`git pull && docker compose up -d --build`. Les parties en cours gardent la version du jeu avec laquelle elles ont commencé. Un jeu modifié doit changer de numéro de version (`manifest.json`) : sinon le serveur garde l’ancienne version déjà installée et l’écrit dans les logs.

## 6. Sauvegarde
Copier `./data` (`webgames.db` et ses fichiers `-wal`/`-shm`, `plugins/`), de préférence après `docker compose stop`.

## 7. Export pour l'IA
`docker compose exec la-croisee node dist/cli.js export --plugin ricochet --out /data/ricochet.jsonl` : le fichier apparaît dans `./data`.

## 8. Dépannage
- `docker compose logs la-croisee` : « site web absent » signifie que `WEB_DIR` ne pointe pas vers le site compilé (l'image le place dans `/app/web`) ; seule l'API répond.
- Erreur `EACCES` sur `/data` : refaire `sudo chown -R 1000:1000 data`.
- `docker compose ps` doit afficher `healthy` (le contrôle interroge `/api/catalog`).
