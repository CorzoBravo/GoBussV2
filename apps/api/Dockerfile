FROM oven/bun:1.4.2-alpine AS base
WORKDIR /app
RUN apk add --no-cache font-dejavu

COPY package.json bun.lock tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

RUN bun install --frozen-lockfile --ignore-scripts

COPY packages/shared packages/shared
COPY apps/api apps/api

WORKDIR /app/apps/api
EXPOSE 3000
CMD ["bun", "run", "start"]
