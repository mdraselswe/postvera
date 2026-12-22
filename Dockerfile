# Postvera web + worker image (host-agnostic; no provider chosen yet).
# Build: docker build -t postvera .
# Web:    docker run --env-file .env.production -p 3000:3000 postvera
# Worker: docker run --env-file .env.production postvera pnpm worker
# Migrate before first start: docker run --env-file .env.production postvera pnpm db:migrate
FROM node:26-alpine AS deps
WORKDIR /app
RUN npm install -g pnpm@12.18.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

FROM node:26-alpine AS build
WORKDIR /app
RUN npm install -g pnpm@12.18.0
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Build without secrets; real env is injected at run time.
ENV APP_ENV=local POSTVERA_DEMO_MODE=true
RUN pnpm build

FROM node:26-alpine AS run
WORKDIR /app
ENV NODE_ENV=production PORT=3000
RUN npm install -g pnpm@12.18.0 && addgroup -S postvera && adduser -S postvera -G postvera
COPY --from=build --chown=postvera:postvera /app ./
USER postvera
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health/ || exit 1
CMD ["sh", "-c", "pnpm db:migrate && pnpm start"]
