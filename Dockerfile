# Imagen única de Centro Integral: la API (NestJS) sirve también la web (Angular).
# Sirve igual para Render, Railway, Fly.io o un servidor propio.
#
#   docker build -t centro-integral .
#   docker run -p 3000:3000 -e DATABASE_URL=... -e JWT_SECRET=... centro-integral

# ───────── Etapa 0: IA del celular (Talita Note, decisiones §33) ─────────
# Baja una sola vez Qwen2.5-1.5B-Instruct (Apache 2.0, unos 890 MB) para servirlo
# desde /ia/ del propio servidor. No manda ningún dato. Si falla, la imagen se arma
# igual y la app ordena por palabras clave. Para no incluirla: --build-arg IA_LOCAL=0.
FROM node:26-slim AS ia
ARG IA_LOCAL=1
COPY ia-local/bajar-modelo.mjs /ia-local/
RUN mkdir -p /ia && if [ "$IA_LOCAL" = "1" ]; then node /ia-local/bajar-modelo.mjs /ia; fi

# ───────── Etapa 1: compilar ─────────
FROM node:26-slim AS build
WORKDIR /app
# Sin telemetría de Prisma, Angular CLI ni paquetes que avisan al instalarse.
ENV CHECKPOINT_DISABLE=1 \
    NG_CLI_ANALYTICS=false \
    SCARF_ANALYTICS=false

# Dependencias primero (se cachean mientras no cambien los package-lock).
COPY frontend/package.json frontend/package-lock.json frontend/
RUN cd frontend && npm ci

COPY backend/package.json backend/package-lock.json backend/prisma.config.ts backend/
COPY backend/prisma backend/prisma
RUN cd backend && npm ci

# Código y compilación.
COPY frontend frontend
RUN cd frontend && npm run build

COPY backend backend
RUN cd backend && npx prisma generate && npm run build

# ───────── Etapa 2: ejecutar ─────────
FROM node:26-slim
# Prisma Migrate necesita OpenSSL.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    CHECKPOINT_DISABLE=1 \
    PORT=3000 \
    FRONTEND_DIR=/app/web
WORKDIR /app/backend

# Se conservan las dependencias de desarrollo: prisma (migraciones) y tsx (seed y scripts).
COPY --from=build /app/backend/package.json /app/backend/prisma.config.ts ./
COPY --from=build /app/backend/node_modules ./node_modules
COPY --from=build /app/backend/dist ./dist
COPY --from=build /app/backend/prisma ./prisma
COPY --from=build /app/backend/scripts ./scripts
COPY --from=build /app/backend/src ./src
COPY --from=build /app/frontend/dist/frontend/browser /app/web
COPY --from=ia /ia /app/web/ia

USER node
EXPOSE 3000
CMD ["sh", "scripts/arrancar.sh"]
