#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
export PATH="/usr/local/cargo/bin:${HOME}/.local/share/solana/install/active_release/bin:${PATH}"

# Devnet / local only.
export SOLANA_CLUSTER="${SOLANA_CLUSTER:-localnet}"
export SOLANA_RPC_URL="${SOLANA_RPC_URL:-http://127.0.0.1:8899}"

mkdir -p .keys target/deploy .data

if [[ ! -f target/deploy/ticketserf-keypair.json ]]; then
  solana-keygen new --no-bip39-passphrase --silent --outfile target/deploy/ticketserf-keypair.json
fi
if [[ ! -f .keys/devnet-wallet.json ]]; then
  solana-keygen new --no-bip39-passphrase --silent --outfile .keys/devnet-wallet.json
fi

PROGRAM_ID="$(solana-keygen pubkey target/deploy/ticketserf-keypair.json)"
echo "TicketSerf program id: ${PROGRAM_ID}"

if ! curl -sf -X POST "$SOLANA_RPC_URL" -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' >/dev/null; then
  echo "Starting local validator (devnet-compatible, not mainnet)…"
  solana-test-validator --reset --quiet --ledger "$ROOT/test-ledger" >/tmp/ticketserf-validator.log 2>&1 &
  echo $! > /tmp/ticketserf-validator.pid
  for i in $(seq 1 40); do
    if curl -sf -X POST "$SOLANA_RPC_URL" -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' | grep -q ok; then
      break
    fi
    sleep 1
  done
fi

solana config set --url "$SOLANA_RPC_URL" --keypair "$ROOT/.keys/devnet-wallet.json" >/dev/null
solana airdrop 100 >/dev/null || true

if [[ -f target/deploy/ticketserf.so ]]; then
  anchor deploy --provider.cluster localnet || echo "Deploy skipped or failed; UI can still run on the mirror ledger."
else
  echo "Program binary missing. Run anchor build, or continue with the mirror ledger."
fi

if [[ ! -d node_modules ]]; then
  npm install
fi

node server/src/index.js >/tmp/ticketserf-server.log 2>&1 &
echo $! > /tmp/ticketserf-server.pid

npm run dev -w app >/tmp/ticketserf-app.log 2>&1 &
echo $! > /tmp/ticketserf-app.pid

echo "TicketSerf demo: http://127.0.0.1:5173"
echo "API: http://127.0.0.1:8787/api/health"
echo "Logs: /tmp/ticketserf-*.log"
