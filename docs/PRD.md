# Tessera Agent Pay — Product Requirements Document

| | |
|---|---|
| **Owner** | Samuel Ojetunde ([@samjay8](https://github.com/samjay8)) |
| **Status** | Draft v0.1, 20 Dec 2026. Nothing in this repo is built yet; see [MVP.md](MVP.md) for the build plan |
| **Target** | [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail), submissions close **29 Dec 2026, 21:00 Lagos (20:00 UTC)** |
| **Builds on** | [Tessera](https://github.com/Use-Tessera/tessera) (FROST threshold signers with per-signer policy) and [tessera-coordinator](https://github.com/Use-Tessera/tessera-coordinator) |

---

## 1. One-line pitch

**Give an AI agent a Stellar wallet it can't drain.** Any agent (Claude, Cursor, a script) pays real x402 and MPP APIs through an MCP tool. Payments inside the policy are signed automatically by Tessera signers; anything bigger is held until a human approves it with one tap on Telegram; anything past the hard ceiling is refused by the signers themselves, whatever the agent or the server says.

## 2. Problem

Agents can now pay for things on Stellar: x402 and MPP payments are live on mainnet, and paid APIs are appearing. But the way an agent gets money today is a raw secret key in an environment variable, or a wallet that signs whatever the agent asks for.

That fails in three ways:

1. **Prompt injection becomes theft.** An agent that reads a malicious web page or API response can be told to "transfer 100 USDC to G… now". With a hot key, it will.
2. **No middle ground between "allowed" and "blocked".** Real budgets have a grey zone: a $3 call is fine, a $40 call might be fine *if a human looks at it*. Hot keys have no way to ask.
3. **Limits live in the wrong place.** Spending caps written into the agent's prompt or app code are enforced by the very thing that might be compromised.

## 3. What already exists (before 14 Dec 2026)

Tessera already proves the hard part, and none of it counts as hackathon work:

- A 2-of-3 FROST group signs as one ordinary Ed25519 account; each signer decodes the transaction or Soroban auth entry itself and enforces amount caps (per transaction, per hour, per day), destination and contract allowlists, and short expiry.
- `tessera-coordinator` exposes `POST /v1/sign` and `POST /v1/authorize` (Soroban authorization entries), idempotency keys, refusal reasons, and a hash-chained audit log.
- A testnet demo where a naive agent pays an API with HTTP 402 and a prompt-injected 100 XLM transfer is refused. **Its README states that this flow follows x402's shape but is not wire-compatible with an x402 facilitator.**

## 4. What is new in Agent Pay (built 20–29 Dec 2026)

1. **Real x402 compatibility.** A Tessera-backed signer for `@x402/stellar`'s exact scheme, so the group pays any standard x402 API through a public facilitator (Coinbase's testnet facilitator or OpenZeppelin Channels), not a custom demo server.
2. **MPP Charge support** (stretch), so the same wallet pays MPP-protected APIs.
3. **An MCP server**, so any MCP-capable agent gets `pay_and_fetch`, `get_budget` and `get_history` tools without ever seeing a key or token beyond its own.
4. **Human-in-the-loop escalation.** A third signer sits behind an approval gate. Out-of-policy payments within a hard ceiling are sent to the owner on Telegram, showing what the *signer decoded*, not what the agent claims. One tap releases that signer's share.
5. **A readable payment history** built from the coordinator's hash-chained audit log.

## 5. Users

| Persona | Need | Success looks like |
|---|---|---|
| **Indie developer running agents** (primary) | Let a coding or research agent buy data/API calls without babysitting it or risking the wallet | Sets a $5/day budget once, gets a Telegram ping only for unusual payments |
| **Small team / startup treasury** | Agents and staff spend from one account with rules no single person or process can bypass | 2-of-3 group where the agent's requests can never exceed the policy |
| **API seller on Stellar** | More agents able to pay safely means more paying customers | Their standard x402 endpoint just works with Tessera-backed agents |

## 6. How it works

### 6.1 The signer layout (2-of-3, one group account)

| Signer | Runs where | Policy | Signs when |
|---|---|---|---|
| **S1 – Agent-side** | Next to the agent / Agent Pay service | Broad: the **hard ceiling** (e.g. 50 USDC per tx, 100 per day, only allowlisted tokens) | Any request within the ceiling |
| **S2 – Auto** | Separate machine/container | Strict: the **auto budget** (e.g. 2 USDC per tx, 5 per hour, 20 per day, allowlisted payees optional) | Requests within the auto budget |
| **S3 – Human** | Behind the **approval gate** | Broad: same ceiling as S1 | Only after the owner taps Approve on Telegram for this exact payment |

Because any 2 of 3 sign as the group:

- **In budget:** S1 + S2 sign automatically. No human involved.
- **Over budget, under ceiling:** S2 refuses, so the request goes to S1 + S3, and S3 waits for a Telegram tap.
- **Over ceiling:** S1 and S3 refuse on their own policy. Even an approved tap can't sign it, and nothing the agent, the coordinator or the API says changes that.

### 6.2 Routing without wasting budget

Tessera signers count spend when they *approve*. If Agent Pay ran S1+S2 first and S2 refused, S1 would already have counted the spend, then count it again on the S1+S3 retry.

So Agent Pay **pre-checks** each request against S2's published policy, using the same policy code the signers run (`tessera check`, or the WASM build used by Tessera's browser policy checker), before choosing a route:

- pre-check passes → coordinator **A** (S1, S2)
- pre-check fails but within S1's ceiling → Telegram approval, then coordinator **B** (S1, S3)
- fails S1's ceiling too → refuse locally with the reasons; no session is run

Coordinators A and B are two instances of the unchanged `tessera-coordinator` with different signer lists for the same group. No coordinator changes are needed for the MVP. The pre-check is an optimisation only: the signers remain the enforcement point.

### 6.3 x402 payment flow

```text
agent ──MCP pay_and_fetch(url, max_price)──▶ Agent Pay
Agent Pay ──GET url──▶ API                        ◀── 402 + PAYMENT-REQUIRED (price, payTo, asset, network)
Agent Pay: check max_price, pre-check policy, pick route (A or B, B waits for Telegram)
Agent Pay builds the SEP-41 transfer(from=group, to=payTo, amount) auth entry (via @x402/stellar client)
Agent Pay ──/v1/authorize──▶ coordinator A or B ──▶ signers decode, check policy, sign shares
Agent Pay ──GET url + X-PAYMENT──▶ API ──▶ facilitator verifies + settles (pays the fee)
API ──200 + body──▶ Agent Pay ──result + tx hash + spend left──▶ agent
```

The group account never submits a transaction and never needs XLM for fees: the facilitator is the source account and fee payer.

### 6.4 The approval gate

A small service in front of S3 that speaks Tessera's `tessera/signer/v1` protocol:

- Passes round-1 (nonce commitment) requests straight through.
- Holds every round-2 request until there is a **matching, unused, unexpired approval**.
- Decodes the payload with Tessera's own `tessera-policy` crate and checks it against the approval: same token contract, same payee, amount ≤ approved amount, approval ≤ 10 minutes old, used once.
- Approvals come from a Telegram bot bound to the owner's chat ID only. The message shows the decoded payee, amount, token, URL and the agent's stated reason, labelled as *unverified*.

Timing: x402 auth entries on Stellar expire after about 12 ledgers (about 60 s) by default, so a human tap can be slower than the entry. Agent Pay therefore asks for approval **first** (on the intent: payee, amount, URL), and only after the tap re-fetches the 402 and builds and signs a fresh auth entry. The gate checks that the fresh entry matches the approved intent.

## 7. Functional requirements

| ID | Requirement | Priority |
|---|---|---|
| F1 | Pay a standard x402 (exact scheme, `stellar:testnet`, USDC) endpoint from a Tessera group via a public facilitator, with no custom server code on the API side | **Must** |
| F2 | MCP server (stdio) exposing `pay_and_fetch`, `get_budget`, `get_history` | **Must** |
| F3 | `pay_and_fetch` takes a `max_price` from the agent and refuses anything above it before any signing | **Must** |
| F4 | Pre-check routing between auto (S1+S2) and human (S1+S3) paths as in §6.2 | **Must** |
| F5 | Telegram approval gate in front of S3 with decoded-payload display, one-time approvals, 10-minute expiry, owner chat ID binding | **Must** |
| F6 | Refusals return every signer's reasons to the agent in plain text | **Must** |
| F7 | Payment history from the coordinator audit log, with chain verification | **Should** |
| F8 | MPP Charge payments through the same signers | **Could** (stretch) |
| F9 | Small web page showing budget left, recent payments and pending approvals | **Could** |
| F10 | Telegram "Deny" and "Pause agent" buttons; pause makes Agent Pay refuse all requests until resumed | **Should** |

## 8. Non-functional requirements

- **Security:** the agent process never holds a key share or the coordinator token for route B. Agent Pay's MCP tools are the agent's only capability. No secrets in logs, repo or Telegram messages.
- **Honesty:** README states exactly what is real on testnet (with transaction hashes) and what is mocked or unaudited.
- **Reproducible:** one `docker compose up` (or one script) brings up 3 signers, 2 coordinators, gate, Agent Pay and a demo paid API on testnet.
- **Latency:** auto-path payment adds no more than ~2 s over a hot-key x402 payment on testnet (two coordinator rounds).
- **Tests:** unit tests for routing, max-price checks and approval matching; one recorded end-to-end testnet run.

## 9. Success metrics (for the hackathon)

- At least **5 real testnet x402 payments** through a public facilitator, hashes in the README.
- Live demo of the three outcomes: auto-paid, human-approved, refused (including a prompt-injection attempt).
- Judges can clone and run the demo in under 15 minutes from the README.

## 10. Out of scope for the hackathon

- Mainnet funds, audits, HSM/enclave share storage.
- Changes to the Tessera signer or coordinator core (any fix found goes upstream as its own PR, clearly dated).
- x402 `upto`/session schemes, MPP Channel mode, non-USDC assets beyond what the facilitator supports.
- Multi-user hosting, accounts, billing.

## 11. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| `@x402/stellar` client signer interface doesn't accept an async remote signer | Blocks F1 | Day-1 spike. Fallback: build the auth entry with `@stellar/stellar-sdk`, sign via `/v1/authorize`, and assemble the `X-PAYMENT` payload ourselves per the exact-scheme spec |
| Facilitator rejects the auth entry (address-credential format, expiry, simulation) | Blocks F1 | Test against both Coinbase testnet and OZ Channels facilitators on day 1; read facilitator error codes |
| Auth entry expires while a human approves | Breaks F5 | Approve the intent first, then build a fresh entry (§6.4) |
| Double-counted spend on S1 when routing changes | Budget drifts | Pre-check (§6.2); document the residual case |
| Time: Wave 12 runs to 23 Dec | Less build time | Spikes only before 23 Dec; MPP and the web page are stretch goals |
| Testnet reset or facilitator outage on demo day | Demo fails | Record the demo video and keep hashes; keep the old custom 402 server as a clearly-labelled fallback |

## 12. Judging fit

| Criterion (points) | How Agent Pay scores |
|---|---|
| **Working product (30)** | Real x402 payments on testnet through a public facilitator; one-command demo; hashes in README |
| **Innovation (25)** | Threshold signing plus human-in-the-loop escalation for agent payments; the limits live in independent signers, not in the agent |
| **Market fit (25)** | Every team running paying agents needs a budget the agent can't override; sellers get safer buyers with zero changes |
| **Code quality (20)** | Small, typed packages; reuses audited FROST crate and existing tested Tessera code; tests and CI |

## 13. Open questions

1. Does the hackathon allow building on pre-existing repos if only new work is submitted? (Assumed yes: new repo, all commits dated after 14 Dec, upstream dependencies listed.)
2. USDC on testnet: which facilitator has the most reliable `stellar:testnet` support this week?
3. Should S3's ceiling equal S1's, or should S3 also cap per day?
