#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [[ ! -d node_modules ]]; then
  npm install
fi

# Fresh mirror ledger for the walkthrough.
rm -rf .data
RATE_LIMIT=2000 CANCEL_GRACE_MS=120000 SWEEP_GRACE_MS=0 node server/src/index.js >/tmp/ticketserf-e2e-server.log 2>&1 &
SERVER_PID=$!
npm run dev -w app >/tmp/ticketserf-e2e-app.log 2>&1 &
APP_PID=$!
cleanup() {
  kill "$SERVER_PID" "$APP_PID" >/dev/null 2>&1 || true
}
trap cleanup EXIT

for i in $(seq 1 40); do
  if curl -sf http://127.0.0.1:8787/api/health >/dev/null && curl -sf http://127.0.0.1:5173 >/dev/null; then
    break
  fi
  sleep 1
done

npx playwright test --config tests/e2e/playwright.config.ts
