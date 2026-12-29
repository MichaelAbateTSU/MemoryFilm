#!/usr/bin/env bash
# Runs the production web build and a worker on this machine in demo mode. Nothing real is charged or sent.
set -euo pipefail
cd "$(dirname "$0")/.."
export NODE_ENV=production ALLOW_DEMO_PROVIDERS=1 APP_URL="${APP_URL:-http://localhost:3000}"
[ -d apps/web/.next/server ] || pnpm build
(cd apps/worker && exec node --import tsx src/main.ts) & WORKER=$!
(cd apps/web && exec node node_modules/next/dist/bin/next start) & WEB=$!
trap 'kill $WORKER $WEB 2>/dev/null || true' EXIT INT TERM
wait -n
