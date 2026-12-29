# Two images from one file:  docker build -f infra/Dockerfile --target web .   (or --target worker)
FROM node:24-bookworm-slim AS manifests
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@12.30.1
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/contracts/package.json packages/contracts/
COPY packages/db/package.json packages/db/
COPY packages/film/package.json packages/film/
COPY packages/services/package.json packages/services/
COPY packages/story/package.json packages/story/

FROM manifests AS web
RUN pnpm install --frozen-lockfile --filter memoryfilm --filter "@memoryfilm/web..."
COPY . .
RUN pnpm --filter @memoryfilm/web build && rm -rf apps/web/.next/cache
ENV NODE_ENV=production
# Local storage and demo mail need this folder. With Supabase and SMTP it stays empty.
RUN mkdir -p .data && chown node:node .data
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
WORKDIR /app/apps/web
CMD ["node", "node_modules/next/dist/bin/next", "start"]

FROM manifests AS worker
# The browser, encoder and fonts are part of the image, so a film renders the same on every host.
RUN apt-get update && apt-get install -y --no-install-recommends chromium ffmpeg fonts-noto-color-emoji fonts-noto-core tini && rm -rf /var/lib/apt/lists/*
RUN pnpm install --frozen-lockfile --prod --filter "@memoryfilm/worker..."
COPY . .
ENV NODE_ENV=production REMOTION_BROWSER_EXECUTABLE=/usr/bin/chromium
RUN mkdir -p .data && chown node:node .data
USER node
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s CMD node -e "fetch('http://127.0.0.1:3001').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
WORKDIR /app/apps/worker
ENTRYPOINT ["tini", "--"]
CMD ["node", "--import", "tsx", "src/main.ts"]
