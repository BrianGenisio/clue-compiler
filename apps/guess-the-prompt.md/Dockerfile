# App Platform / Docker: Express API + static frontend (paths match backend/src/config.js).
FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY backend/package.json backend/package-lock.json ./backend/

WORKDIR /app/backend
RUN npm ci --omit=dev

# Merge source over npm install (node_modules from previous layer stays — not in build context).
COPY backend/ ./

WORKDIR /app
COPY frontend ./frontend

WORKDIR /app/backend

ENV NODE_ENV=production

CMD ["node", "src/server.js"]
