# syntax=docker.io/docker/dockerfile:1

# Bun >= 1.4 is required: the Vite 8 / SvelteKit 3 build does not complete on older Bun runtimes.
FROM docker.io/oven/bun:1.4-slim AS base

# Install build dependencies from the committed lockfile
FROM base AS deps
WORKDIR /app

COPY package.json bun.lock .npmrc ./
RUN bun install --frozen-lockfile

# Install runtime dependencies separately so build tools stay out of the final image.
FROM base AS production-deps
WORKDIR /app
COPY package.json bun.lock .npmrc ./
RUN bun install --frozen-lockfile --production --ignore-scripts

# Rebuild the source code only when needed
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

RUN apt update && apt install -y git

RUN \
    if [ -f .env ]; then echo ".env file found, continuing..."; else echo ".env file not found, exiting..."; exit 1; fi

RUN bun run build-release

RUN rm -rf .env

# Production image, copy all the files and run bun
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production

# The Debian base of this image ships groupadd/useradd but not addgroup/adduser.
RUN groupadd --system --gid 1001 nodejs
RUN useradd --system --uid 1001 --gid nogroup --no-create-home --shell /usr/sbin/nologin svelte

COPY --from=builder --chown=svelte:nodejs /app/build ./build
COPY --from=builder --chown=svelte:nodejs /app/package.json ./package.json
COPY --from=production-deps --chown=svelte:nodejs /app/node_modules ./node_modules
COPY --from=production-deps --chown=svelte:nodejs /app/bun.lock ./bun.lock

USER svelte

EXPOSE 3000

ENV ORIGIN="http://localhost:3000"
ENV PORT=3000

ENV HOSTNAME="0.0.0.0"
CMD ["node", "build"]
