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

## Repo map

| Path | State | What it is |
|---|---|---|
| `packages/tessera-x402/src/signer.ts` | done | `createTesseraSigner`, `withExpiration`, `verifySignedEntry` |
| `packages/tessera-x402/src/coordinator.ts` | done | `CoordinatorClient` (`authorize`, `group`), typed errors from 403/503/other |
| `packages/tessera-x402/test/signer.test.ts` | done, 11 tests | fake coordinator signs with a keypair (an aggregate FROST signature is an ordinary Ed25519 signature) |
| `demo/policies/*.toml` | done | S1 ceiling 50/tx 100/day, S2 auto 2/tx 5/h 20/day, S3 = ceiling; USDC testnet SAC `CBIELTK6…DAMA` |
| `packages/router`, `packages/mcp`, `gate/`, `demo/api`, `demo/agent`, `scripts/` | not started | see "Next steps" |

## How to run what exists

```sh
npm ci
npm run typecheck && npm test && npm run build
```

Two files still need committing from a local clone: `package-lock.json`
(after `npm install`) and `.github/workflows/ci.yml` (Node 22: install,
typecheck, test, build). See PROGRESS.md "Known issues".

The cloud workspace that wrote this code **cannot reach Stellar testnet,
friendbot or facilitators** (network allowlist). Every testnet step runs on
Samuel's machine.

## Next steps, in order

1. **M1, first real payment (Samuel's machine).**
   1. Bring up a 2-of-3 group with tessera-coordinator's `examples/compose`
      (or `scripts/testnet-demo.sh`), using `tessera dkg`.
   2. Fund the group with friendbot, add a USDC trustline, get testnet USDC.
   3. Run Stellar's [x402 quickstart](https://developers.stellar.org/docs/build/apps/x402/quickstart-guide)
      server with a public facilitator (Coinbase testnet, or OpenZeppelin
      Channels with an API key).
   4. Replace the quickstart client's key signer with `createTesseraSigner`
      (README snippet), using S2-auto and S1-ceiling policies on the signers.
   5. Record the tx hash in PROGRESS.md.
   - If the facilitator rejects the entry, check: the payer is a G-account
     (fine for the SDK path), the entry's expiry ≤ `max_validity_ledgers`, and
     that the coordinator has `rpc` set (else pass `latestLedger`).
2. **`packages/mcp`** (`@modelcontextprotocol/sdk`, stdio): `pay_and_fetch`
   (`url`, `method`, `body?`, `max_price`, `reason`), `get_budget`,
   `get_history`. Use `x402Client.registerPolicy` or `onBeforePaymentCreation`
   to read the 402 requirements, enforce `max_price` and call the router
   before anything is signed. Mark API responses as untrusted in the tool
   descriptions.
3. **`packages/router`**: load the three policies; tessera-wasm `check()`
   (build `bindings/wasm` with `wasm-pack`, or vendor its pkg output) plus the
   local spend windows; return `auto | human | refused(reasons)`.
4. **`gate/` (Rust)**: a `tessera/signer/v1` proxy in front of S3; depends on
   `tessera-core` and `tessera-policy` by git tag `v0.3.0`; round 1 passes
   through; round 2 decodes with `tessera-policy` and needs an approval with the
   same token, payee and network, amount ≤ approved, ≤ 10 min old, unused.
   Telegram bot by long polling, callbacks only from `OWNER_CHAT_ID`.
5. **`demo/`**: Express + `@x402/express` with `/report` 0.01, `/dataset` 5,
   `/news` 0.01 (body carries the prompt injection); a scripted agent for the
   three scenes; `compose.yaml`; `scripts/setup-testnet.sh` and `demo.sh`.
6. **Submission**: README with tx hashes for all three scenes, "how to run",
   honest limits; demo video; DoraHacks BUIDL. Checklist in docs/MVP.md §6.

Cut order if late: web page → MPP → Pause button → `get_budget` → Claude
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

1. Which public facilitator is most reliable on `stellar:testnet` this week?
2. Should S3 also carry its own per-day cap, lower than S1's?
3. Can tessera-wasm be consumed from npm, or must it be built from the tessera
   repo at a pinned tag?

## Contacts

Owner: Samuel Ojetunde ([@samjay8](https://github.com/samjay8), Telegram
@samjay8). He also maintains Tessera, so upstream fixes can land there in
their own dated PRs.
