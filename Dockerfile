# syntax=docker/dockerfile:1
# Étape 1 : compilation complète (moteur, SDK, serveur, site, zips des jeux)
FROM node:24-bookworm-slim AS build
RUN corepack enable
WORKDIR /src
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build && pnpm pack:games

# Étape 2 : dépendances de production du serveur seulement (sans devDependencies)
FROM node:24-bookworm-slim AS prod-deps
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/engine/package.json packages/engine/
COPY packages/sdk/package.json packages/sdk/
COPY packages/server/package.json packages/server/
RUN pnpm install --prod --frozen-lockfile --filter @webgames/server... --ignore-scripts
COPY --from=build /src/packages/engine/dist packages/engine/dist
COPY --from=build /src/packages/sdk/dist packages/sdk/dist
COPY --from=build /src/packages/server/dist packages/server/dist

# Étape finale
FROM node:24-bookworm-slim
ENV NODE_ENV=production \
    DATA_DIR=/data \
    WEB_DIR=/app/web \
    BUNDLED_PLUGINS_DIR=/app/games \
    PORT=3000 \
    HOST=0.0.0.0 \
    TRUST_PROXY=1
COPY --from=prod-deps /app /app
COPY --from=build /src/packages/web/dist /app/web
COPY --from=build /src/dist/games/*.zip /app/games/
RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
WORKDIR /app/packages/server
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/catalog').then(r=>process.exit(r.status===200?0:1),()=>process.exit(1))"]
CMD ["node", "dist/cli.js", "start"]
