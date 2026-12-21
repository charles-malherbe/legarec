# Enrichment service (apps/enrichment): the HTTP service and its command line.
FROM node:26.13.1-trixie-slim@sha256:abe7e5a82b61a8ef67b315b85497c9e65173387ccf2f4a029248184b8e020be5 AS base
# The version named by packageManager in package.json: Node 26 no longer ships corepack.
RUN npm install --global --ignore-scripts --no-audit --no-fund pnpm@12.23.0
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/enrichment/package.json apps/enrichment/
COPY packages/platform/package.json packages/platform/

FROM base AS build
RUN pnpm install --frozen-lockfile --filter legarec --filter @legarec/enrichment...
COPY packages/platform packages/platform
COPY apps/enrichment apps/enrichment
RUN pnpm --filter @legarec/enrichment build

# Only what the programs need once they are built.
FROM base AS production
RUN pnpm install --frozen-lockfile --prod --filter @legarec/enrichment

FROM node:26.13.1-trixie-slim@sha256:abe7e5a82b61a8ef67b315b85497c9e65173387ccf2f4a029248184b8e020be5
# Nothing to install once in production.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /opt/yarn* /usr/local/bin/yarn /usr/local/bin/yarnpkg
ENV NODE_ENV=production
WORKDIR /app/apps/enrichment
COPY --from=production /repo/node_modules /app/node_modules
COPY --from=production /repo/apps/enrichment/node_modules ./node_modules
COPY --from=build /repo/apps/enrichment/package.json ./package.json
COPY --from=build /repo/apps/enrichment/dist ./dist
COPY --from=build /repo/apps/enrichment/data/disposable_domains.txt ./data/disposable_domains.txt
# The volumes take the owner and the rights of these two folders when they are created.
RUN install -d -o 10118 -g 10118 -m 700 /data /sauvegardes
# Never 1000: on the server, this number is the account used for development. Not root either.
USER 10118:10118
EXPOSE 3100
CMD ["node", "dist/main.js"]
