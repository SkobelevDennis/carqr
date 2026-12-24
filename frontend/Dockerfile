# syntax=docker/dockerfile:1

# Контекст сборки — корень репозитория (см. docker-compose.yml).

FROM node:22-alpine AS deps
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund

# --- Разработка: Vite dev server с HMR ---
FROM deps AS dev
ENV NODE_ENV=development
COPY frontend/index.html frontend/vite.config.ts frontend/tsconfig.json ./
COPY frontend/src ./src
EXPOSE 5173
CMD ["npm", "run", "dev"]

# --- Сборка статики ---
FROM deps AS build
# Vite встраивает VITE_* в статику на этапе сборки (production-конфиг).
ARG VITE_SMARTCAPTCHA_CLIENT_KEY=""
ARG VITE_SMARTCAPTCHA_SCRIPT_URL=""
ENV VITE_SMARTCAPTCHA_CLIENT_KEY=$VITE_SMARTCAPTCHA_CLIENT_KEY
ENV VITE_SMARTCAPTCHA_SCRIPT_URL=$VITE_SMARTCAPTCHA_SCRIPT_URL
COPY frontend/index.html frontend/vite.config.ts frontend/tsconfig.json ./
COPY frontend/src ./src
RUN npm run build

# --- Production: nginx ---
FROM nginx:1.27-alpine AS prod
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
EXPOSE 80
