# syntax=docker/dockerfile:1

# Контекст сборки — корень репозитория (см. docker-compose.yml).

FROM node:22-alpine AS deps
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --no-audit --no-fund

# --- Разработка: hot-reload через tsx watch ---
FROM deps AS dev
ENV NODE_ENV=development
COPY backend/tsconfig.json ./
COPY backend/src ./src
COPY db /app/db
EXPOSE 3000
CMD ["npm", "run", "dev"]

# --- Сборка TypeScript ---
FROM deps AS build
COPY backend/tsconfig.json ./
COPY backend/src ./src
RUN npm run build && npm prune --omit=dev

# --- Production ---
FROM node:22-alpine AS prod
WORKDIR /app/backend
ENV NODE_ENV=production
COPY --from=build /app/backend/node_modules ./node_modules
COPY --from=build /app/backend/dist ./dist
# Исходники нужны служебным CLI-скриптам (db:seed, qr:print и др. через tsx) в prod-образе.
COPY --from=build /app/backend/src ./src
COPY --from=build /app/backend/package.json ./package.json
COPY db /app/db
USER node
EXPOSE 3000
CMD ["node", "dist/index.js"]
