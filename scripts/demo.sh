#!/usr/bin/env bash
# One command for the Agent Pay demo on Stellar testnet.
#
#   scripts/demo.sh            set up, start everything, run the scenes, stop
#   scripts/demo.sh setup      one-time: group keys, funding, USDC trustline + 20 USDC
#   scripts/demo.sh up         start signers, coordinators, (gate), facilitator, demo API
#   scripts/demo.sh run [1|2|3|all]   run the scripted agent (default: all scenes available)
#   scripts/demo.sh down       stop what this script started
#   scripts/demo.sh status     what is running and the group account
#
# Scene 2 (approve on Telegram) needs TELEGRAM_BOT_TOKEN and OWNER_CHAT_ID. Without them the
# gate is not started and only scenes 1 and 3 run; nothing is faked.
# Needs: Node >= 22.12 (override with NODE=...), the tessera, tessera-signer, tessera-coordinator
# and tessera-gate binaries in $AP_BIN (see HANDOFF.md), curl, and internet for testnet.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
S=$ROOT/state
NODE=${NODE:-node}
BIN=${AP_BIN:-$HOME/work/ap/bin}
export PATH="$BIN:$PATH"
mkdir -p "$S"

need() { command -v "$1" >/dev/null 2>&1 || { echo "missing: $1" >&2; exit 1; }; }

check_env() {
  need "$NODE"; need curl
  for b in tessera tessera-signer tessera-coordinator; do need "$b"; done
  local v; v=$("$NODE" -p 'process.versions.node')
  "$NODE" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=12)?0:1)' \
    || { echo "Node >= 22.12 required (found $v). Set NODE=/path/to/node." >&2; exit 1; }
  [ -d node_modules ] || { echo "run: npm ci && npm run build" >&2; exit 1; }
  [ -f packages/mcp/dist/server.js ] || { echo "run: npm run build" >&2; exit 1; }
}

gate_on() { [ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ -n "${OWNER_CHAT_ID:-}" ]; }

wait_http() { # url name
  for _ in $(seq 1 60); do curl -fsS -o /dev/null "$1" 2>/dev/null && return 0; sleep 1; done
  echo "timed out waiting for $2 ($1)" >&2; return 1
}

spawn() { # name cmd...
  local name=$1; shift
  nohup "$@" >"$S/$name.log" 2>&1 </dev/null &
  echo $! >>"$S/demo-pids"
}

cmd_setup() {
  check_env
  scripts/devnet.sh init
  if [ -f "$S/.setup-done" ]; then echo "setup already done"; return; fi
  scripts/devnet.sh up bootstrap
  COORD_URL=http://127.0.0.1:7410 COORD_TOKEN=$(cat "$S/token") GROUP=$(cat "$S/account") \
    "$NODE" scripts/testnet-setup.mjs 20
  scripts/devnet.sh down
  touch "$S/.setup-done"
}

cmd_up() {
  check_env
  [ -f "$S/.setup-done" ] || { echo "run scripts/demo.sh setup first" >&2; exit 1; }
  cmd_down
  if gate_on; then
    need tessera-gate
    GATE=1 scripts/devnet.sh up demo
  else
    scripts/devnet.sh up demo
    echo "no TELEGRAM_BOT_TOKEN/OWNER_CHAT_ID: gate off, Scene 2 will not run"
  fi
  spawn facilitator "$NODE" demo/api/facilitator.mjs
  wait_http http://127.0.0.1:4022/supported facilitator
  FACILITATOR_URL=http://127.0.0.1:4022 spawn api "$NODE" demo/api/server.mjs
  # The API answers 402 on a paid route once it is up.
  for _ in $(seq 1 60); do
    [ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:4021/report || true)" = 402 ] && break; sleep 1
  done
  echo "up. group $(cat "$S/account")"
}

cmd_run() {
  check_env
  local which=${1:-}
  if [ -z "$which" ]; then if gate_on; then which=all; else which=13; fi; fi
  export TESSERA_GROUP=$(cat "$S/account")
  export TESSERA_COORDINATOR_URL=http://127.0.0.1:7410
  export TESSERA_COORDINATOR_TOKEN=$(cat "$S/token")
  export TESSERA_COORDINATOR_B_URL=http://127.0.0.1:7411
  if gate_on; then export GATE_URL=http://127.0.0.1:7423 GATE_TOKEN=$(cat "$S/gate-token"); fi
  export API_URL=${API_URL:-http://127.0.0.1:4021}
  if [ "$which" = 13 ]; then
    "$NODE" demo/agent/agent.mjs 1
    "$NODE" demo/agent/agent.mjs 3
  else
    "$NODE" demo/agent/agent.mjs "$which"
  fi
}

cmd_down() {
  [ -s "$S/demo-pids" ] && xargs -r kill <"$S/demo-pids" 2>/dev/null || true
  : >"$S/demo-pids" 2>/dev/null || true
  scripts/devnet.sh down || true
}

cmd_status() {
  echo "group: $(cat "$S/account" 2>/dev/null || echo none)"
  for p in 7401 7402 7403 7410 7411 7423 4022 4021; do
    (exec 3<>/dev/tcp/127.0.0.1/$p) 2>/dev/null && echo ":$p up" || echo ":$p down"
  done
}

case ${1:-all} in
  setup) cmd_setup;;
  up) cmd_up;;
  run) shift; cmd_run "${1:-}";;
  down) cmd_down;;
  status) cmd_status;;
  all) trap cmd_down EXIT; cmd_setup; cmd_up; cmd_run;;
  *) sed -n 2,13p "$0"; exit 2;;
esac
