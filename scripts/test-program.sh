#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
export PATH="/usr/local/cargo/bin:${HOME}/.local/share/solana/install/active_release/bin:${PATH}"
anchor test --validator legacy
