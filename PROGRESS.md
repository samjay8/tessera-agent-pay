# Progress

What's done, what's next and what was decided. Update this in the same commit
as the work. Background for a new contributor: [HANDOFF.md](HANDOFF.md).

**Deadline:** Tue 29 Dec 2026, 21:00 Lagos. **Target:** submitted by 18:00.

## Milestones

| Milestone | Target date | Status | Evidence |
|---|---|---|---|
| Repo, PRD, MVP plan | 20 Dec | Done | `docs/` |
| Spike: x402 client signer interface | 21 Dec | Done | Decision D1 |
| `tessera-x402` adapter + tests | 21 Dec | Done (unit-tested) | 11 tests in `packages/tessera-x402/test` |
| Signer policies for S1/S2/S3 | 21 Dec | Done | `demo/policies` |
| UI design: landing page, console, phone approval | 21 Dec | Landing done; console and phone to restyle | `docs/DESIGN.md` |
| **M1**: first Tessera-signed x402 payment on testnet via a public facilitator | 23 Dec | Not started | tx hash goes here |
| **M2**: MCP `pay_and_fetch`, Claude buys `/report` | 24 Dec | Not started | |
| Router pre-check + Scene 1 and Scene 3 | 25 Dec | Not started | |
| **M3**: Telegram gate, Scene 2 approved from the phone | 26 Dec | Not started | tx hash goes here |
| `get_history`, `get_budget`, one-command demo, tests | 27 Dec | Not started | |
| README with hashes, demo video, feature freeze 22:00 | 28 Dec | Not started | |
| Submitted on DoraHacks | 29 Dec | Not started | BUIDL link |

## Acceptance tests (docs/MVP.md §5)

| # | Test | Status |
|---|---|---|
| T1 | Auto payment for `/report` | Not run |
| T2 | Refused above `max_price` before signing | Not run |
| T3 | Human route approved on Telegram | Not run |
| T4 | Human route denied, no session | Not run |
| T5 | Expired or reused approval refused by the gate | Not run |
| T6 | 100 USDC to unknown payee refused | Not run |
| T7 | Sixth 1-USDC call in an hour goes to human | Not run |
| T8 | Tampered audit line fails `audit verify` | Not run |
| T9 | Telegram callback from another chat ignored | Not run |

## Testnet evidence

| Scene | Tx hash | Date |
|---|---|---|
| Auto pay | — | |
| Human approved | — | |
| Injection refused | (no tx; refusal log) | |

## Decisions

- **D1 (21 Dec): use the SDK path, not a hand-built payload.** `@x402/stellar`
  2.34's `ClientStellarSigner` accepts an `authorizeEntry` override, which
  `AssembledTransaction.signAuthEntries` calls with the entry, the expiry and
  the network passphrase. `tessera-x402` implements that override against
  `/v1/authorize`, so the rest of the x402 client (simulation, payload
  assembly, `X-PAYMENT`) stays stock. The fallback in docs/MVP.md §3.1 is not
  needed.
- **D2 (21 Dec): re-verify the coordinator's answer client-side.** The
  coordinator already verifies the aggregate, but checking invocation, nonce,
  expiry and the group signature again means a compromised coordinator can't
  hand back a different payment.
- **D3 (21 Dec): idempotency key = hash of the entry after the expiry is set.**
  A retried request reuses the coordinator's first answer instead of spending
  the signers' limits twice.
- **D4 (21 Dec): two coordinator instances = two routes.** The coordinator
  picks the first `threshold` signers to answer, so routes are separate
  coordinator configs (A: S1+S2, B: S1+S3), with no coordinator changes.

## Known issues and risks

- **CI workflow not committed yet.** The GitHub connector used to push cannot
  write `.github/workflows/`. Add `.github/workflows/ci.yml` from a local clone
  (Node 22: `npm install`, `npm run typecheck`, `npm test`, `npm run build`).
- **No `package-lock.json` committed** (too large for the connector's push).
  Run `npm install` and commit the lockfile from a local clone.

- Not yet run against a real facilitator (workspace has no testnet access).
- tessera-wasm `check()` assumes zero spend; the router must add spend windows.
- x402 entries can expire in ~60 s; the human route must approve first, then
  build a fresh entry.

## Log

- **2026-12-21 (afternoon)**: UI designed on a design canvas (landing page in the final mosaic look; console and phone approval in an earlier look). Tokens and rules written to docs/DESIGN.md.

- **2026-12-21**: Read `@x402/stellar` 2.34 and `@stellar/stellar-sdk` 17.5
  sources; found the `authorizeEntry` override (D1). Built
  `packages/tessera-x402` (signer, coordinator client, typed errors) on the
  coordinator's OpenAPI; 11 unit tests pass, typecheck clean. Added S1/S2/S3
  policies in Tessera v0.3.0 format, CI, CONTRIBUTING, SECURITY, CHANGELOG,
  HANDOFF and this file.
- **2026-12-20**: Created the repo with PRD and MVP plan.
