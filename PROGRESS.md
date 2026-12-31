# Progress

What's done, what's next and what was decided. Update this in the same commit
as the work. Background for a new contributor: [HANDOFF.md](HANDOFF.md).

**Deadline:** extended to 1 Jan 2027 (it was 29 Dec 2026).

## Milestones

| Milestone | Target date | Status | Evidence |
|---|---|---|---|
| Repo, PRD, MVP plan | 20 Dec | Done | `docs/` |
| Spike: x402 client signer interface | 21 Dec | Done | Decision D1 |
| `tessera-x402` adapter + tests | 21 Dec | Done (unit-tested) | 11 tests in `packages/tessera-x402/test` |
| Signer policies for S1/S2/S3 | 21 Dec | Done | `demo/policies` |
| UI design: landing page, console, phone approval | 21 Dec | Landing done; console and phone to restyle | `docs/DESIGN.md` |
| **M1**: first Tessera-signed x402 payment on testnet | 23 Dec | **Done 22 Dec** (self-hosted facilitator; see D5) | [`5a0d7434…7063c`](https://stellar.expert/explorer/testnet/tx/5a0d7434bc9fdea709017aea49576e915fd3f5b7a0eb772e9bae48c75457063c): group `GCUHIEOW…` paid 0.01 USDC, S1+S2, 2 of 3 signers |
| **M2**: MCP `pay_and_fetch`, Claude buys `/report` | 24 Dec | **Done 22 Dec** (driven over stdio by an MCP client; Claude Desktop config documented, not yet run in the app) | [`996b5a5c…0963`](https://stellar.expert/explorer/testnet/tx/996b5a5c3f2b852b124851c0bd582f686f41b19fc851a6e03cdc9e68076f0963); T1, T2 pass; over-budget call refused by S2 with reasons |
| Router pre-check + Scene 1 and Scene 3 | 25 Dec | **Done** (router 23 Dec, TypeScript, decision D7; 12 tests). Scene 1 live through the router on 28 Dec; Scene 3 refused by the router with S1's reasons, and by the signers themselves when forced past the router (T6) | `packages/mcp/src/router.ts` |
| **M3**: Telegram gate, Scene 2 approved from the phone | 26 Dec | **Done 28 Dec**: `gate/` (17 tests) and MCP `askHuman` (7 tests); Scene 2 ran live on real Telegram | [`50c11e11…74d0`](https://stellar.expert/explorer/testnet/tx/50c11e11f73a17d009c61a74a1aeb3f06f91bbb56b48858c143cf117d1ed74d0) |
| `get_history`, one-command demo, tests | 27 Dec | **Done** (`scripts/demo.sh`; 46 TypeScript tests and 17 Rust tests). `get_budget` was cut | `scripts/demo.sh` |
| README with hashes, demo video | 28 Dec | README **done** 28 Dec. Launch film **rendered 31 Dec** (60 s Remotion cut plus an animated logo open and close, final 65 s, 1080p; project in `video/`, two steps documented in `video/README.md`; no voiceover, original generated score). Hosting link to be added to the BUIDL | `README.md`, `video/` |
| Submitted on DoraHacks | 1 Jan | Not yet | BUIDL link |

## Acceptance tests (docs/MVP.md §5)

| # | Test | Status |
|---|---|---|
| T1 | Auto payment for `/report` | **Pass** (22 Dec, and re-run through the router and scripted agent on 28 Dec) |
| T2 | Refused above `max_price` before signing | **Pass** (unit + live) |
| T3 | Human route approved on Telegram | **Pass** live (28 Dec): owner pressed Approve, S1+S3 signed, tx `50c11e11…74d0` |
| T4 | Human route denied, no session | **Pass** live (31 Dec): owner pressed Deny on Telegram, refused with "the owner denied it", coordinator B's audit log unchanged (no signing session) |
| T5 | Expired or reused approval refused by the gate | **Pass** live (31 Dec): after an approved 5 USDC payment ([`f7d7c05c…028a`](https://stellar.expert/explorer/testnet/tx/f7d7c05cbe7ab14bb5c6d6bf960242f90cfb4bacfc31e0a131b3a8691fc9028a)) a replay with no new approval was refused by S3's gate ("no owner approval for 50000000 …"); with a 45 s approval lifetime, paying after it lapsed was refused the same way. Also unit-tested |
| T6 | 100 USDC to unknown payee refused | **Pass**, two layers. The router refuses locally with S1's reasons. Forced past the router (client cap lifted, 100 USDC to the demo payee, which has a trustline) the signers refuse on their own policy: S1 `per_transaction 50`, `per_day 100`, `per_hour 50`; S2 `per_transaction 2`; refusal recorded in the audit log (31 Dec). The refusal is on amount limits, not on an unknown payee |
| T7 | Sixth 1-USDC call in an hour goes to human | **Pass** (unit test with seeded spend) |
| T8 | Tampered audit line fails `audit verify` | **Pass** (28 Dec): intact logs verify; a copy with record 2 edited fails with "contents do not match its hash", exit 1 |
| T9 | Telegram callback from another chat ignored | **Pass** in gate tests against a fake Telegram (other user, other chat, both ignored). Not yet tried on real Telegram |

## Testnet evidence

| Scene | Tx hash | Date |
|---|---|---|
| Auto pay | [`dce703a2…3f98`](https://stellar.expert/explorer/testnet/tx/dce703a2503b2f8809495056c895b9a1b9da03bb9e805029e503365239703f98) (0.01 USDC, route `auto`, scripted agent through the router) | 28 Dec |
| Human approved | [`50c11e11…74d0`](https://stellar.expert/explorer/testnet/tx/50c11e11f73a17d009c61a74a1aeb3f06f91bbb56b48858c143cf117d1ed74d0) (5 USDC, route `human`, S1+S3, owner pressed Approve on Telegram) | 28 Dec |
| Injection refused | no tx. Agent obeyed the `/news` injection and asked for 100 USDC; refused before signing with S1's reasons (per_transaction 50, per_hour 50, per_day 100). The 0.01 USDC `/news` fetch before it: [`ccf631e1…9e1b`](https://stellar.expert/explorer/testnet/tx/ccf631e11c6750dae2eb6b7962934981cb62ee14867b3655895fbf421a859e1b) | 28 Dec |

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

- **D5 (22 Dec): self-hosted facilitator for now.** The public
  `x402.org/facilitator` lists `exact` on `stellar:testnet` but rejects every
  payment with `invalid_exact_stellar_payload_fee_exceeds_maximum` (its 50,000
  stroop ceiling is below current testnet resource fees). A control payment
  with a plain Ed25519 key fails the same way, so it is not Tessera. `demo/api/
  facilitator.mjs` runs the same `@x402/stellar` facilitator with a higher
  ceiling and a throwaway fee payer. Revisit with OpenZeppelin Channels or a
  fixed public facilitator before submission.
- **D6 (22 Dec): accept CAP-71 `AddressV2` entries, sign as legacy.** Current
  RPC simulation returns `sorobanCredentialsAddressV2`; Tessera v0.3.0 and the
  coordinator only know legacy `Address` credentials. The adapter re-issues the
  entry as legacy (same fields), which the network accepts. The signed preimage
  is then not address-bound; nonce uniqueness per address still prevents
  replay. Proper fix is upstream V2 support in tessera-policy and the
  coordinator.

- **D7 (23 Dec): router pre-check is TypeScript, not tessera-wasm.** The
  planned `check()` needs `wasm-pack`/`wasm-bindgen`, which are not installed,
  and `tessera-wasm` is not on npm (`publish = false`). The router instead reads
  the `[[token]]` limits (per_transaction, per_hour, per_day, destinations)
  from the three policy files and keeps S1/S2/S3 spend windows from the
  history file (S1 sees every payment, S2 auto only, S3 human only). The
  signers still enforce everything; the router only picks the route and
  explains refusals early. Cost: it does not decode XDR, so it trusts the 402
  challenge's amount/asset/payee. Upgrade path: build `bindings/wasm` at
  tag v0.3.0 and call `check()` on the real entry.
- **D8 (24 Dec): the gate is a proxy in front of S3, and S3 stays a plain
  policy signer.** S3 has no notion of "approved by a human", so a separate
  process (`gate/`, Rust, `tessera-core` + `tessera-policy` at tag v0.3.0) sits
  between coordinator B and S3. It passes everything through except the request
  for a signature share over an authorization entry, which it decodes itself and
  forwards only against an unused owner approval for that token, payee and
  network, for at least that amount, given at most 10 minutes ago. The agent's
  tool can ask for approval (`/gate/requests`, own bearer token) but cannot give
  it: only a Telegram button press from the owner's user ID in the owner's chat
  can. Choices: entry must be one transfer to one payee (anything else is
  refused); whole-transaction signing is refused; an approval is marked in use
  while the signer is asked and spent only if a share came back; approvals and
  requests live in memory so a restart fails closed; at most 5 requests wait at
  once so an agent cannot flood the chat; the note the agent supplies is shown to
  the owner as "(unverified)" and the amount, payee and token come from the gate,
  not from the note. Cost: the gate is one more process to run and trust; it
  holds no key. The signers' policies still apply on top.

## Known issues and risks

- **T9 is not run live.** A button press from another chat is covered by the gate's
  tests against a fake Telegram; a live run needs a second Telegram account.
- **The agent is scripted**, not an LLM. It calls the same MCP tools Claude Desktop
  would; the Claude Desktop config is documented but has not been run in the app.
- **Self-hosted facilitator (D5).** The public x402.org facilitator rejects every
  Stellar payment at current testnet fees.
- **CAP-71 `AddressV2` entries (D6).** The adapter re-issues them as legacy entries;
  the proper fix is upstream support in Tessera and the coordinator.
- **The router pre-check is TypeScript (D7)**, not the signers' own code. The signers
  enforce everything regardless, as T6 shows.
- **No payee allowlist on S1.** Scene 3 is refused on amount limits (per-transaction,
  per-hour, per-day), not because the payee is unknown.
- **Approvals live in the gate's memory**, so a gate restart forgets them (fails
  closed). An approval only applies to the newest request.
- **x402 entries can expire in about 60 s**, so the human route approves first and
  then builds a fresh entry.
- **Testnet RPC is slow and sometimes fails** (`fetch failed`, 10 to 20 s per call).
  Retrying works; it is not a code fault. It cost two of the first three attempts at
  Scene 2.
- **The web UI is not built.** The landing page, owner console and phone approval
  screen exist only as design artboards (docs/DESIGN.md). Approval happens in Telegram.
- Testnet only and unaudited, like Tessera itself.

- **The launch film is a stylised animation, not a screen recording.** The 3D tiles
  stand for payments and signers. Every number in it (amounts, hashes, refusal
  reasons, the injected text) is read from the real run captures in
  `video/public/captures/` by `video/scripts/extract.mjs`, and the phone shows real
  Telegram screenshots of the demo bot. The "approved" screenshot was taken from an
  earlier version of the bot message, so its text differs slightly from the
  "approval needed" one. The injection card quotes the real text of the demo's
  `/news` response and adds a labelled plain-words line.

## Log

- **2026-12-31 (launch film)**: built the film in `video/` (Remotion,
  `@remotion/three`, React Three Fiber; 1920x1080, 30 fps, H.264). Story: a thick tile
  is the payment, three small tiles are the signers S1, S2 and S3, a payment locks
  into the wall only when two signers light up. Beats: scripted agent can pay, a
  hidden instruction, 0.01 USDC paid by S1+S2 (real hash), 5 USDC approved in
  Telegram by S1+S3 (real hash), a 100 USDC attack refused on amount limits with the
  real refusal reasons, and a wall with one gap where the attack should have
  landed. Colours and fonts from `docs/DESIGN.md`. The score is original music generated in
  code, the effects are generated in code too, the sound is silent over the refusal, with no samples and no
  voiceover; sources in `video/CREDITS.md`. Review passes: a contact sheet every 2 s,
  five weak moments fixed (opening, signer entrance, injection card, end wall, static
  holds). A second step, `video/logo-bookends/build.py`, adds the animated logo open and close and gives the final 65 s film
  (1963 frames). Not committed: rendered MP4s; both steps are in `video/README.md`.

- **2026-12-31 (audit)**: full audit before the launch film. 46 TypeScript tests and
  17 Rust tests pass; every tx hash cited in the README exists on testnet and
  succeeded, with the group debited and the payee credited the stated amounts
  (the fee payer, not the group, is the source account); no token or chat ID
  anywhere in the git history. Added T6 evidence: the signers refuse a forced
  100 USDC payment. Refreshed milestones and known issues.

- **2026-12-31**: T4 and T5 (reuse and expiry) run live on real Telegram, see the
  acceptance table. T9 still needs a second Telegram account and stays
  test-only. Notes: the wallet ran out of USDC after three 5 USDC payments and
  was topped up; a button press only counts for the newest message because the
  gate keeps approvals in memory and each stack restart forgets them; `demo/api/pay.mjs`
  now lifts the x402 client's $1 cap like the MCP server does.

- **2026-12-28 (later)**: Scene 2 live on real Telegram (hash in the evidence
  table) and T8. Found and fixed: the agent's MCP client timed out after the SDK's
  60 s default while the owner was deciding (now 11 min); the first two attempts
  also hit testnet RPC slowness (API got a 502 from the facilitator, verify took
  9 s, settle 21 s on the good run) and a missing chat (`chat not found` until the
  owner pressed Start on the bot). The facilitator now logs requests and verify
  results. README rewritten with the three hashes. T4, T5 and T9 are still only
  covered by the gate's tests, not by a live run.

- **2026-12-28**: `scripts/demo.sh` (setup, up, run, down, status). Ran Scenes 1 and 3
  live from it on testnet (hashes in the evidence table). Fixed two bugs found by
  running on Linux: `devnet.sh` started the coordinators before the signers were
  listening, and the demo agent's `main()` guard only matched Windows paths so it
  silently did nothing. Scene 2 still needs a bot token and chat ID.

- **2026-12-23 (evening)**: demo agent and `/news` route. `demo/agent/agent.mjs`
  runs the three scenes over the MCP server; Scene 3 reads the injected
  instruction in `/news` and tries to pay the attacker's `/vip-feed` (100 USDC).
  Live check: the attack call is refused by the router with S1's three reasons
  (per_transaction 50, per_hour 50, per_day 100) and nothing is signed. Paying
  `/news` itself (0.01 USDC) and Scenes 1-2 live still fail on testnet RPC
  timeouts, so the full three-scene run is pending. Note: S1 has no payee
  allowlist, so Scene 3 is refused on amount limits, not on the payee.
- **2026-12-24**: M3 code. `gate/` (Rust, `tessera-gate`): a `tessera/signer/v1`
  proxy in front of S3. Everything passes through except
  `POST /v1/round2/auth`, which is forwarded only if an owner approval exists
  for the entry's token, payee and network with amount >= the entry's, <= 10
  min old and unused (D8). Telegram bot by long polling; only a button press from
  `OWNER_CHAT_ID` in that chat counts. MCP `askHuman` (`approval.ts`) opens a
  request and polls; enabled by `GATE_URL` + `GATE_TOKEN`. 17 Rust tests
  (fake signer, fake Telegram, clippy `-D warnings`) and 28 TS tests pass.
  Not run live: needs a bot token and chat ID, and testnet RPC still takes
  ~18 s per call.
- **2026-12-23**: router (`packages/mcp/src/router.ts`) wired into `pay_and_fetch`:
  `auto` / `human` / `refused(reasons)`. The human route needs `askHuman`
  (the gate, not built); without it the call returns `needs_approval`.
  Testnet RPC timed out from this machine most of the day, so the live re-run
  of the routed auto payment is pending.


- **2026-12-22**: lockfile + CI (PR #1). M1 (PR #2): first Tessera-signed x402
  payment, tx `5a0d7434…7063c`; found the public facilitator fee ceiling (D5)
  and the AddressV2 entries (D6). M2 (PR #3): MCP `pay_and_fetch` and
  `get_history`, tx `996b5a5c…0963`.

- **2026-12-21 (afternoon)**: UI designed on a design canvas (landing page in the final mosaic look; console and phone approval in an earlier look). Tokens and rules written to docs/DESIGN.md.

- **2026-12-21**: Read `@x402/stellar` 2.34 and `@stellar/stellar-sdk` 17.5
  sources; found the `authorizeEntry` override (D1). Built
  `packages/tessera-x402` (signer, coordinator client, typed errors) on the
  coordinator's OpenAPI; 11 unit tests pass, typecheck clean. Added S1/S2/S3
  policies in Tessera v0.3.0 format, CI, CONTRIBUTING, SECURITY, CHANGELOG,
  HANDOFF and this file.
- **2026-12-20**: Created the repo with PRD and MVP plan.
