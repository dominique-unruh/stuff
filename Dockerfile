# node:24-trixie-slim (Debian 13), pinned by digest. Update via:
#   docker pull node:24-trixie-slim && docker inspect --format '{{index .RepoDigests 0}}' node:24-trixie-slim
FROM node:24-trixie-slim@sha256:4d00acb4bcc42c454c4eb801526f7ad7f772ea3bd4fd168c5cc2e384abcbb9d4 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json vite.config.ts ./
COPY client ./client
COPY shared ./shared
COPY server ./server
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:24-trixie-slim@sha256:4d00acb4bcc42c454c4eb801526f7ad7f772ea3bd4fd168c5cc2e384abcbb9d4
ENV NODE_ENV=production \
    STUFF_HTTP_PORT=9000 \
    STUFF_DB_ROOT=/opt/stuff-db \
    STUFF_CONTEXT=/people/unruh/stuff \
    STUFF_ALLOWED_HOSTS=qis.rwth-aachen.de,centroid.qis.rwth-aachen.de,localhost
WORKDIR /opt/stuff-server
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/shared ./shared
COPY --from=build /app/server ./server
# uid 1000 (user "node" in the base image), must match the owner of the DB volume
USER 1000:1000
EXPOSE 9000
# APPLICATION_SECRET (at least 32 characters) must be provided via the environment
CMD ["node", "server/src/main.ts"]
