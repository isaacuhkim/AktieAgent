# Stage 1: Build TypeScript server/core and React web bundle
FROM node:22-alpine AS builder

WORKDIR /app
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json tsconfig.node.json tsconfig.web.json vite.config.ts ./
COPY core ./core
COPY server ./server
COPY web ./web
COPY electron/main.ts ./electron/main.ts

RUN npm run build:node && npm run build:web

# Stage 2: Minimal production runtime (non-root, no devDependencies, no user data)
FROM node:22-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATA_DIR=/data

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist/core ./dist/core
COPY --from=builder /app/dist/server ./dist/server
COPY --from=builder /app/dist/web ./dist/web
COPY data/sample/portfolio.example.json ./data/sample/portfolio.example.json

RUN mkdir -p /data && chown -R node:node /app /data

USER node
EXPOSE 3000
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health > /dev/null || exit 1

CMD ["node", "dist/server/index.js"]
