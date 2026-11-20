FROM node:24-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
ENV DATABASE_URL=file:/app/db/application.db
RUN npx prisma generate && npm run build

FROM node:24-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build --chown=node:node /app /app
RUN mkdir -p /app/.local /app/db && chown -R node:node /app/.local /app/db
ENV NODE_ENV=production
ENV APP_BIND_HOST=0.0.0.0
ENV PORT=3000
EXPOSE 3000
USER node
CMD ["node", "tools/container-start.cjs"]
