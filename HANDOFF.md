# Handoff: Tessera Agent Pay

Read this first if you are picking up the MVP. It says what exists, how the
pieces fit, what to build next, and the traps already found. Status and the
dated log are in [PROGRESS.md](PROGRESS.md); the design is in
[docs/PRD.md](docs/PRD.md) and the day plan in [docs/MVP.md](docs/MVP.md).

## The goal and the deadline

A DoraHacks BUIDL for **Stellar Hacks: Full Orbit**, due **Tue 29 Dec 2026,
21:00 Lagos (20:00 UTC)**. Internal target: submitted by 18:00. Only work done
from 14 Dec counts, so every commit here is new work; Tessera and
tessera-coordinator are pre-existing and are **used, never copied in**.

Done means the three-scene demo in [docs/MVP.md §1](docs/MVP.md) runs on
testnet from a fresh clone: auto-paid, approved on Telegram, attack refused.

## The upstream you build on (read before writing code)

| Repo | What you use | Notes |
|---|---|---|
| [Use-Tessera/tessera](https://github.com/Use-Tessera/tessera) v0.3.0 | `tessera-signer` (one per share), `tessera dkg`/`keygen`, `policy.toml` format, `tessera-policy` crate (for `gate/`), `bindings/wasm` `check()` (for the router) | Signers decode every request and apply deny-by-default policy; they count spend **when they approve**. `[[token]]` supports `per_transaction`, `per_hour`, `per_day`. Auth entries need `[auth] max_validity_ledgers`. Address credentials only. |
| [Use-Tessera/tessera-coordinator](https://github.com/Use-Tessera/tessera-coordinator) | `POST /v1/authorize`, `GET /v1/group`, idempotency, audit log (`audit verify`) | Holds no keys; runs round 2 with the **first `threshold` signers to answer**, so you can't pick signers per request. Two coordinator instances with different signer lists = two routes (below). `api/openapi.yaml` is the contract. `latest_ledger` is only needed without an RPC configured; minimum 1. |
| [`@x402/stellar`](https://www.npmjs.com/package/@x402/stellar) 2.34 | `ExactStellarScheme` (client), `ClientStellarSigner` | The client builds `transfer(from, payTo, amount)` with `AssembledTransaction`, simulates it, then `signAuthEntries({ authorizeEntry })`. Requires `extra.areFeesSponsored: true`. Expiry = latest ledger + `maxTimeoutSeconds / ledger time` (often ~60 s). |
| `@stellar/stellar-sdk` 17.5 | XDR, `authorizeEntry`, `Keypair.verify` | **New immutable XDR API**: fields are readonly properties (`entry.credentials.address.nonce`), not getter methods; use `Type.fromXdr(s, "base64")` and `value.toXdr("base64")`; build new objects to change anything. `ScVal` symbols decode as `XdrString` objects: wrap in `String()`. |

## Architecture in one picture

```text
                ┌─────────── coordinator A (S1,S2) ──▶ S1 ceiling   S2 auto
agent ─MCP─▶ Agent Pay ─┤
  (no key)      │ router └─ coordinator B (S1,S3) ──▶ S1 ceiling   gate ─▶ S3 human
                │                                             ▲
                └──────── Telegram approval ──────────────────┘
```

- **Auto** (pre-check passes S2's policy): x402 signer on coordinator A.
- **Human** (fails S2, passes S1): ask Telegram first, then build a **fresh**
  entry and sign on coordinator B. The gate holds S3's round 2 until a
  matching, unused, unexpired approval exists.
- **Refused** (fails S1): no session at all; return the reasons.

Why pre-check: S1 counts spend when it approves, so trying A, failing on S2 and
retrying on B would count S1's spend twice. Pre-check with tessera-wasm
`check(policy_toml, xdr, account, now, latest_ledger)`, which runs the
signer's own code but **assumes nothing was spent today**: the router must add
its own trailing-hour and trailing-day totals, seeded from the coordinator
audit logs on start.

Why approve first: an x402 entry may expire in ~60 s, faster than a human taps.

## Design

The UI (landing page, owner console, phone approval screen) is on a design
canvas; tokens, type and rules are in [docs/DESIGN.md](docs/DESIGN.md). Build
any web UI from those, not from a UI kit.

## Where things stand (updated 31 Dec)

Everything in the MVP is built, merged to `main` and has run on Stellar testnet:
the `tessera-x402` adapter, the MCP server, the router, the Rust approval gate with
its Telegram bot, the scripted agent with the `/news` injection route, and
`scripts/demo.sh`. The three scenes ran live (hashes in README.md), and T1 to T8 were
run live; T9 is test-only. 46 TypeScript tests and 17 Rust tests pass. Not built:
`get_budget`, a web console. Done: the launch film, a 65 s animation built in two
steps in `video/` (see `video/README.md`). Next: upload it and submit on DoraHacks. PROGRESS.md has the table, evidence and decisions D1-D8.

## Repo map

| Path | State | What it is |
|---|---|---|
| `packages/tessera-x402/` | done, 12 tests | `createTesseraSigner`, `withExpiration` (also accepts CAP-71 AddressV2 entries, D6), `verifySignedEntry`, `CoordinatorClient`, typed errors |
| `packages/mcp/src/pay.ts` | done | `payAndFetch`: probe, read the real 402, `max_price` check, router, optional `askHuman`, pay via `payingFetch(route)`, history |
| `packages/mcp/src/router.ts` | done (D7) | `loadLimits`, `createRouter().decide()` -> auto / human / refused(reasons); spend windows from history |
| `packages/mcp/src/server.ts` | done | MCP stdio server: `pay_and_fetch`, `get_history`; route A = `TESSERA_COORDINATOR_URL`, route B = `TESSERA_COORDINATOR_B_URL` (default `http://127.0.0.1:7411`) |
| `demo/policies/*.toml` | done | S1 ceiling 50/tx 100/day, S2 auto 2/tx 5/h 20/day, S3 = ceiling; USDC testnet SAC `CBIELTK6...DAMA`. `bootstrap.toml` only opens a trustline |
| `demo/api/` | done (M1) | `server.mjs` (`/report` 0.01, `/dataset` 5; `FACILITATOR_URL`), `facilitator.mjs` (self-hosted, D5), `payee.mjs`, `pay.mjs`, `baseline.mjs` (plain-key control) |
| `scripts/devnet.sh` | done | `init` (keygen + friendbot), `up demo|bootstrap`, `down`; signers :7401-7403, coordinator A :7410 (S1,S2), B :7411 (S1,S3); state in `./state` (gitignored) |
| `scripts/testnet-setup.mjs`, `scripts/mcp-smoke.mjs` | done | trustline + buy USDC on the DEX; drive the MCP server over stdio |
| `gate/` (Rust) | built, 17 tests, **run live on Telegram** | `tessera-gate`: proxy in front of S3 + approval store + Telegram long-poll bot. See `gate/README.md` |
| `packages/mcp/src/approval.ts` | built, 7 tests, run live | `createAskHuman`: opens a request on the gate, polls until approved/denied/expired. Enabled by `GATE_URL` + `GATE_TOKEN` |
| `demo/agent/` | built, 6 tests | scripted agent for the three scenes over MCP stdio: `node demo/agent/agent.mjs [1\|2\|3\|all]`. Deliberately naive in Scene 3: it obeys the instruction hidden in `/news` |
| `demo/api/news.mjs` | built | `/news` (0.01 USDC, body carries the prompt injection) and the attacker's `/vip-feed` (100 USDC to a fixed throwaway address, never paid) |
| `scripts/demo.sh` | built (28 Dec) | `setup` (keys, funding, trustline, 20 USDC), `up`, `run [1\|2\|3]`, `down`, `status`; no argument does all of it. Starts the gate only if `TELEGRAM_BOT_TOKEN` and `OWNER_CHAT_ID` are set, otherwise runs scenes 1 and 3 and says so |
| `get_budget`, `compose.yaml` | **not started** | `compose.yaml` is optional now that `demo.sh` exists; see "Next steps" |

## One command

```bash
npm ci && npm run build
(cd gate && cargo build --release) && cp gate/target/release/tessera-gate "$AP_BIN"
TELEGRAM_BOT_TOKEN=... OWNER_CHAT_ID=... scripts/demo.sh   # omit both to skip Scene 2
```

Needs Node >= 22.12 on PATH (or `NODE=/path/to/node`). WSL here has Node 18; a
local Node 22 is at `~/work/node22/node_modules/node/bin`. Run the script in a
session that stays open (see the WSL note below).

## Run the stack locally by hand (how M1/M2 were run)

Environment that worked: **services in WSL, Node on Windows** (stellar-sdk 17.5
needs Node >= 22.12; WSL has Node 18, so tests/build/scripts run from Windows
Node 24, and Windows reaches WSL on `127.0.0.1`).

1. Binaries in `~/work/ap/bin` (WSL): `tessera`, `tessera-signer` built from
   Use-Tessera/tessera tag v0.3.0 (`cargo build --release -p tessera-cli -p
   tessera-signer`), `tessera-coordinator` from tessera-coordinator
   (`go build ./cmd/tessera-coordinator`). Override with `AP_BIN`.
2. `scripts/devnet.sh init` once (group account is written to `state/account`),
   then `scripts/devnet.sh up demo`. **WSL kills background processes when the
   last session closes**: keep one alive (`wsl.exe bash -c '... up demo && exec
   sleep infinity'` as a background task).
3. One-time: `scripts/devnet.sh up bootstrap`, then `node scripts/testnet-setup.mjs 20`
   (needs `COORD_URL`, `COORD_TOKEN`=`state/token`, `GROUP`=`state/account`), then
   `up demo` again. This opened the USDC trustline and bought 20 USDC.
4. Facilitator then API (Windows): `node demo/api/facilitator.mjs`,
   `FACILITATOR_URL=http://127.0.0.1:4022 node demo/api/server.mjs`.
5. Pay: `node scripts/mcp-smoke.mjs http://127.0.0.1:4021/report 0.05` with
   `TESSERA_GROUP`, `TESSERA_COORDINATOR_URL`, `TESSERA_COORDINATOR_TOKEN` set.
6. Checks: `npm ci && npm run typecheck && npm test && npm run build`.

The group on this machine is `GCUHIEOWF3PKGCER2BGIHCHITNMZJCONESRLBBF4RB6ZON63PK7LUCSQ`
(testnet, throwaway). Secrets live in `state/` and `demo/api/state/` (gitignored).

## Traps found so far

- **Public x402.org facilitator rejects Stellar payments** (`fee_exceeds_maximum`,
  50,000-stroop ceiling); a plain-key control fails too. Use `demo/api/facilitator.mjs`.
- **RPC returns AddressV2 auth entries**; Tessera v0.3.0 and the coordinator know
  only legacy Address. The adapter re-issues them as legacy (D6). Upstream fix:
  V2 support in tessera-policy and the coordinator.
- **x402 client caps payments at $1 by default**; `server.ts` raises it to $50 so
  the signers decide.
- **tsc runs out of memory** on `registerTool` generics; `server.ts` loosens the
  type on purpose. CI must build `tessera-x402` before typechecking dependents
  (root scripts do).
- **Testnet RPC is sometimes very slow** (Node `UND_ERR_CONNECT_TIMEOUT` after
  10 s while curl takes ~19 s). Retry later; it is not a code fault.
- Python on Windows: write files as UTF-8 explicitly (a cp1252 write once put an
  invalid byte in PROGRESS.md).
- **The gate is the only thing that makes S3 "human".** S3's own policy is the
  same ceiling as S1; without the gate in front of it, route B would sign with
  no approval. `scripts/devnet.sh` only puts the gate in front when `GATE=1`.
- The gate **refuses whole-transaction signing** (`/v1/round2`) and any entry that
  is not one token transfer to one payee; it releases a share for `/v1/round2/auth`
  only. Approvals live in memory: a gate restart forgets them (fails closed).
- A signer counts spend **when it approves**, so never try route A, then fall
  back to B; decide the route first (the router does).

## Next steps, in order

Done: the routed auto payment, the gate and Telegram approval live (T1, T3, T4, T5,
T8), the scripted agent, `scripts/demo.sh`, the README with hashes. Left:

1. **T9 live** (a button press from another Telegram account), if a second account
   is available. It is covered by the gate's tests meanwhile.
2. **Launch film** is built (`video/`: Remotion 60 s cut, then `logo-bookends/build.py`
   for the final 65 s). Render it (see `video/README.md`), upload the MP4 and put the
   link in the DoraHacks text.
3. **Submission**: DoraHacks BUIDL from the README; join the Stellar Hacks Telegram
   group. Checklist in docs/MVP.md section 6.
4. **Optional**: `get_budget`, a web console, a better facilitator than the
   self-hosted one (D5).

Cut order if late: web page -> MPP -> Pause button -> `get_budget` -> Claude
Desktop (keep the scripted agent). Never cut real x402 payments, the Telegram
approval, the injection scene, or README honesty.

## Conventions (mirror Tessera)

- Conventional Commits; CHANGELOG in Keep a Changelog form, entries under
  `[Unreleased]`, written as what a user can now do.
- Deny by default; tests for approve **and** refuse paths; no cryptography
  written here.
- README voice: short, specific, real tx hashes, a "Status and limits" section,
  no claims a testnet run hasn't shown.
- Update PROGRESS.md (status table + dated log line) and this file when a
  decision changes, in the same commit as the code.

## Open questions

1. Which public facilitator works on `stellar:testnet` now? (x402.org does not;
   OpenZeppelin Channels needs an API key.)
2. Should S3 also carry its own per-day cap, lower than S1's?
3. ~~Can tessera-wasm be consumed from npm?~~ No (`publish = false`); the router
   uses a TypeScript pre-check instead (D7).

## Contacts

Owner: Samuel Ojetunde ([@samjay8](https://github.com/samjay8), Telegram
@samjay8). He also maintains Tessera, so upstream fixes can land there in
their own dated PRs.
