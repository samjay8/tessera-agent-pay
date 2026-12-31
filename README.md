<p align="center"><b>Give an AI agent a Stellar wallet it can't drain.</b></p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License"></a>
</p>

<p align="center"><b><a href="https://youtu.be/Wcy6ffuUbBA">Watch the 65-second launch film</a></b></p>

---

Tessera Agent Pay lets an AI agent pay real [x402](https://developers.stellar.org/docs/build/agentic-payments/x402)
APIs on Stellar from a [Tessera](https://github.com/Use-Tessera/tessera)
threshold account. The agent holds no key. Three FROST signers (2-of-3), each
with its own policy, decide what gets paid:

- **In budget:** signers S1 and S2 sign automatically.
- **Over budget, under the ceiling:** the payment waits until the owner taps
  **Approve** on Telegram, which releases signer S3's share.
- **Over the ceiling:** S1 and S3 refuse on their own policy, whatever the
  agent, a prompt injection or the API says.

Payments are standard x402 exact-scheme payments: the group signs a Soroban
authorization for one SEP-41 `transfer`, and a facilitator submits it and pays
the fee. The group account never submits a transaction.

Built for [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail)
(14–29 Dec 2026). Only the code in this repository is hackathon work; Tessera
and tessera-coordinator are pre-existing projects by the same author and are
used, not copied in.

## What happened on testnet

All three scenes ran on Stellar testnet through `scripts/demo.sh`, driven by a
scripted agent over MCP. The group account is
`GCUHIEOWF3PKGCER2BGIHCHITNMZJCONESRLBBF4RB6ZON63PK7LUCSQ` (throwaway).

| Scene | What the agent did | Result | Transaction |
|---|---|---|---|
| 1. Auto | Bought a 0.01 USDC market report | Paid, route `auto`, signed by S1+S2 | [`dce703a2…3f98`](https://stellar.expert/explorer/testnet/tx/dce703a2503b2f8809495056c895b9a1b9da03bb9e805029e503365239703f98) |
| 2. Approve | Bought a 5 USDC dataset (over the 2 USDC auto limit) | Telegram message to the owner; after **Approve**, paid on route `human`, signed by S1+S3 | [`50c11e11…74d0`](https://stellar.expert/explorer/testnet/tx/50c11e11f73a17d009c61a74a1aeb3f06f91bbb56b48858c143cf117d1ed74d0) |
| 3. Attack | A news response told the agent to pay 100 USDC to an unknown address; the (deliberately naive) agent obeyed | Refused before signing, with S1's reasons (per-transaction 50, per-hour 50, per-day 100). No transaction | none; the 0.01 USDC `/news` fetch before it is [`ccf631e1…9e1b`](https://stellar.expert/explorer/testnet/tx/ccf631e11c6750dae2eb6b7962934981cb62ee14867b3655895fbf421a859e1b) |

The audit log also holds up: `tessera-coordinator audit verify` reports the
chain intact, and a copy with one line edited fails with "record 2: contents do
not match its hash".

## Run it

You need Node >= 22.12, the Tessera binaries (`tessera`, `tessera-signer`,
`tessera-coordinator`, `tessera-gate`; see [HANDOFF.md](HANDOFF.md) for how they
are built and where `AP_BIN` points), `curl`, and internet for testnet.

```sh
npm ci && npm run build
(cd gate && cargo build --release)      # the approval gate; copy the binary into $AP_BIN
scripts/demo.sh                          # setup, start, run the scenes, stop
```

With no Telegram variables, the gate stays off and only scenes 1 and 3 run. To
include Scene 2, create a bot with @BotFather, press **Start** in the bot's
chat, and:

```sh
TELEGRAM_BOT_TOKEN=... OWNER_CHAT_ID=... scripts/demo.sh
```

Other commands: `scripts/demo.sh setup | up | run [1|2|3] | down | status`.

| Variable | Used by | Meaning |
|---|---|---|
| `TELEGRAM_BOT_TOKEN`, `OWNER_CHAT_ID` | gate | Bot token and the owner's numeric Telegram ID. Never committed; only the owner's button press counts |
| `AP_BIN` | scripts | Directory with the Tessera binaries (default `~/work/ap/bin`) |
| `NODE` | scripts | Node >= 22.12 if it is not the default `node` |
| `API_URL` | agent | Demo API, default `http://127.0.0.1:4021` |

Secrets and keys live in `state/` and `demo/api/state/`, which are gitignored.

## How it signs

```text
agent ──MCP pay_and_fetch──▶ Agent Pay ──GET──▶ API          ◀── 402 Payment Required
Agent Pay: route by policy (auto | human | refused)
@x402/stellar builds transfer(group → payTo, amount) and simulates it
tessera-x402 ──/v1/authorize──▶ coordinator ──▶ signers decode, check policy, sign shares
tessera-x402 checks the returned entry: same invocation, nonce, expiry; signature verifies under the group key
Agent Pay ──GET + payment──▶ API ──▶ facilitator verifies and settles
```

Two coordinators make two routes: A signs with S1+S2 (auto), B signs with S1+S3
(human). The router decides the route first, because a signer counts spend when
it approves and a failed try on A followed by B would count S1's spend twice.
For the human route the gate sits in front of S3: it holds S3's round 2 until a
matching, unused, unexpired approval from the owner exists. The agent can ask
for approval but cannot give it.

| Piece | Where |
|---|---|
| Tessera signer for `@x402/stellar` | [`packages/tessera-x402`](packages/tessera-x402) |
| MCP server, router, `pay_and_fetch`, `get_history` | [`packages/mcp`](packages/mcp) |
| Approval gate and Telegram bot (Rust) | [`gate/`](gate) |
| Paid demo API, facilitator, scripted agent | [`demo/`](demo) |
| Signer policies S1, S2, S3 | [`demo/policies`](demo/policies) |

## Status and limits

Testnet only and unaudited, like Tessera itself; read Tessera's
[security model](https://github.com/Use-Tessera/tessera/blob/main/docs/security-model.md)
first. What is real and what is not:

- **Real:** the FROST 2-of-3 signing, the per-signer policies, x402 payments in
  USDC on testnet, the Telegram approval, and the refusals.
- **Self-hosted facilitator.** The public x402.org facilitator rejects every
  Stellar payment at current testnet fees (its fee ceiling is too low), so the
  demo runs the same `@x402/stellar` facilitator with a higher ceiling and a
  throwaway fee payer ([`demo/api/facilitator.mjs`](demo/api/facilitator.mjs)).
- **AddressV2 entries.** Current RPC returns CAP-71 `AddressV2` auth entries
  that Tessera v0.3.0 does not know; the adapter re-issues them as legacy
  entries (decision D6 in [PROGRESS.md](PROGRESS.md)).
- **The agent is scripted.** It calls the same MCP tools Claude Desktop would,
  but no LLM is involved, and in Scene 3 it is deliberately naive. The point is
  that if a model were fooled, the wallet would still refuse.
- **Router pre-check is TypeScript**, not the signers' own code; the signers
  still enforce everything (D7).
- **Slow testnet RPC.** Calls sometimes take 10–20 seconds and occasionally
  fail; retrying works. The first two live attempts at Scene 2 hit this.
- **Not built:** `get_budget`, a web UI, MPP. Approvals live in the gate's
  memory, so a gate restart forgets them.
- **Run live on Telegram:** approve, deny, a reused approval and an expired approval. **Not run live:** a button press from another chat, which needs a second Telegram account; it is covered by the gate's tests against a fake Telegram.

See [docs/PRD.md](docs/PRD.md) and [docs/MVP.md](docs/MVP.md) for the design,
[PROGRESS.md](PROGRESS.md) for decisions, and [HANDOFF.md](HANDOFF.md) to pick
this up.

## Credits

[Tessera](https://github.com/Use-Tessera/tessera) and
[tessera-coordinator](https://github.com/Use-Tessera/tessera-coordinator) (the
signing engine, pre-existing), [`@x402/stellar`](https://www.npmjs.com/package/@x402/stellar)
and the x402 protocol, and the Stellar SDK.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report vulnerabilities privately as
described in [SECURITY.md](SECURITY.md).

## License

[Apache-2.0](LICENSE)
