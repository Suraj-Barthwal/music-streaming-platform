# --- build web ---
FROM node:22-slim AS web
WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# --- build server ---
FROM node:22-slim AS server
WORKDIR /server
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY server/package*.json ./
RUN npm ci
COPY server/ ./
RUN npm run build && npm prune --omit=dev

# --- runtime ---
FROM node:22-slim
ENV NODE_ENV=production WEB_DIST=/app/web DATABASE_PATH=/data/harmonystream.db AUDIO_CACHE_DIR=/data/audio YTDLP_PYTHON=python3
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pip ffmpeg ca-certificates \
 && pip install --no-cache-dir --break-system-packages "yt-dlp[default]" && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=server /server/node_modules ./node_modules
COPY --from=server /server/dist ./dist
COPY --from=server /server/tools ./tools
COPY --from=server /server/package.json ./
COPY --from=web /web/dist ./web
VOLUME /data
EXPOSE 4000
USER node
CMD ["node", "dist/index.js"]
