#!/usr/bin/env bash
# Local Tessera 2-of-3 group for Agent Pay on Stellar testnet.
#
#   scripts/devnet.sh init             keygen (2-of-3), fund the group with friendbot
#   scripts/devnet.sh up <policy-set>  start 3 signers + coordinators A (S1,S2) and B (S1,S3)
#                                      policy-set: "demo" (S1/S2/S3 policies) or "bootstrap"
#   scripts/devnet.sh down             stop everything this script started
#
# Needs tessera, tessera-signer, tessera-coordinator on PATH (or in $AP_BIN).
# State lives in ./state (gitignored): shares, signer state, audit logs, tokens.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
BIN=${AP_BIN:-$HOME/work/ap/bin}
export PATH="$BIN:$PATH"
S=$ROOT/state
mkdir -p "$S"

cmd=${1:-}
case $cmd in
init)
  [ -f "$S/shares/share-1.json" ] && { echo "already initialised: $(cat "$S/account")"; exit 0; }
  mkdir -p "$S/shares"
  umask 077
  echo "demo-$(date +%s)-$RANDOM$RANDOM" >"$S/passphrase"
  echo "tok-$RANDOM$RANDOM$RANDOM" >"$S/token"
  TESSERA_PASSPHRASE=$(cat "$S/passphrase") tessera keygen --threshold 2 --signers 3 --out "$S/shares" | tail -1 | tee "$S/account"
  A=$(cat "$S/account")
  curl -fsS "https://friendbot.stellar.org/?addr=$A" >/dev/null
  echo "funded $A"
  ;;
up)
  set_=${2:?policy set: demo|bootstrap}
  TESSERA_PASSPHRASE=$(cat "$S/passphrase"); TESSERA_TOKEN=$(cat "$S/token"); TESSERA_API_TOKEN=$TESSERA_TOKEN
  export TESSERA_PASSPHRASE TESSERA_TOKEN TESSERA_API_TOKEN
  pol() { # signer number -> policy file
    if [ "$set_" = bootstrap ]; then echo "$ROOT/demo/policies/bootstrap.toml"; return; fi
    case $1 in 1) echo "$ROOT/demo/policies/s1-ceiling.toml";; 2) echo "$ROOT/demo/policies/s2-auto.toml";; 3) echo "$ROOT/demo/policies/s3-human.toml";; esac
  }
  "$0" down >/dev/null 2>&1 || true
  : >"$S/pids"
  for i in 1 2 3; do
    mkdir -p "$S/signer-$i"
    cat >"$S/signer-$i.toml" <<CFG
listen = "127.0.0.1:740$i"
network = "testnet"
share = "$S/shares/share-$i.json"
policy = "$(pol $i)"
state_dir = "$S/signer-$i"
token_env = "TESSERA_TOKEN"
CFG
    nohup tessera-signer --config "$S/signer-$i.toml" >"$S/signer-$i.log" 2>&1 </dev/null &
    echo $! >>"$S/pids"
  done
  coord() { # name port signer-a signer-b
    cat >"$S/coordinator-$1.toml" <<CFG
listen = "127.0.0.1:$2"
network = "testnet"
rpc = "https://soroban-testnet.stellar.org"
audit_log = "$S/audit-$1.jsonl"
api_token_env = "TESSERA_API_TOKEN"
[[signer]]
url = "http://127.0.0.1:740$3"
token_env = "TESSERA_TOKEN"
[[signer]]
url = "http://127.0.0.1:740$4"
token_env = "TESSERA_TOKEN"
CFG
    nohup tessera-coordinator serve --config "$S/coordinator-$1.toml" >"$S/coordinator-$1.log" 2>&1 </dev/null &
    echo $! >>"$S/pids"
  }
  sleep 1
  coord a 7410 1 2
  coord b 7411 1 3
  sleep 2
  echo "up ($set_): coordinator A :7410 (S1,S2), B :7411 (S1,S3)"
  ;;
down)
  [ -s "$S/pids" ] && xargs -r kill <"$S/pids" 2>/dev/null || true
  : >"$S/pids" 2>/dev/null || true
  ;;
*) sed -n 2,9p "$0"; exit 2;;
esac
