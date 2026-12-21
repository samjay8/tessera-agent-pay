<p align="center"><b>Give an AI agent a Stellar wallet it can't drain.</b></p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License"></a>
</p>

---

Tessera Agent Pay lets any AI agent pay real [x402](https://developers.stellar.org/docs/build/agentic-payments/x402)
APIs on Stellar from a [Tessera](https://github.com/Use-Tessera/tessera)
threshold account. The agent holds no key. Three FROST signers, each with its
own policy, decide what gets paid:

- **In budget:** signers S1 and S2 sign automatically.
- **Over budget, under the ceiling:** the payment waits until the owner taps
  **Approve** on Telegram, which releases signer S3's share.
- **Over the ceiling:** S1 and S3 refuse on their own policy, whatever the
  agent, a prompt injection or the API says.

Payments are standard x402 exact-scheme payments: the group signs a Soroban
authorization for one SEP-41 `transfer`, and a public facilitator submits it
and pays the fee. The group account never submits a transaction.

Built for [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail)
(14–29 Dec 2026). Only the code in this repository is hackathon work; Tessera
and tessera-coordinator are pre-existing projects by the same author.

## Status

| Piece | State |
|---|---|
| [`packages/tessera-x402`](packages/tessera-x402): Tessera signer for `@x402/stellar` | **Done, unit-tested** against a fake coordinator; not yet run on testnet |
| `packages/router`: auto / human / refused routing | Not started |
| `packages/mcp`: `pay_and_fetch`, `get_budget`, `get_history` | Not started |
| `gate/`: Telegram approval gate in front of S3 | Not started |
| `demo/`: paid API, agent, compose | Policies only |

Progress, decisions and next steps: [PROGRESS.md](PROGRESS.md). Picking this
up as a new contributor or agent: [HANDOFF.md](HANDOFF.md).

## How it signs

```text
agent ──MCP pay_and_fetch──▶ Agent Pay ──GET──▶ API          ◀── 402 Payment Required
Agent Pay: route by policy (auto | human | refused)
@x402/stellar builds transfer(group → payTo, amount) and simulates it
tessera-x402 ──/v1/authorize──▶ coordinator ──▶ signers decode, check policy, sign shares
tessera-x402 checks the returned entry: same invocation, nonce, expiry; signature verifies under the group key
Agent Pay ──GET + payment──▶ API ──▶ facilitator verifies and settles
```

`tessera-x402` plugs into the x402 client through the `authorizeEntry`
override that `@x402/stellar`'s `ClientStellarSigner` exposes:

```ts
import { x402Client, wrapFetchWithPayment } from "@x402/fetch";
import { ExactStellarScheme } from "@x402/stellar/exact/client";
import { createTesseraSigner } from "@tessera-agent-pay/tessera-x402";

const signer = createTesseraSigner({
  address: "G…",                                  // the Tessera group account
  coordinator: { url: "http://127.0.0.1:7400", token: process.env.COORDINATOR_TOKEN },
});
const client = new x402Client().register("stellar:testnet", new ExactStellarScheme(signer));
const pay = wrapFetchWithPayment(fetch, client);
const res = await pay("https://api.example.com/report");
```

## Development

```sh
npm install
npm run typecheck && npm test && npm run build
```

## Status and limits

Testnet only and unaudited, like Tessera itself; read Tessera's
[security model](https://github.com/Use-Tessera/tessera/blob/main/docs/security-model.md)
first. See [docs/PRD.md](docs/PRD.md) and [docs/MVP.md](docs/MVP.md) for the
full design.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report vulnerabilities privately as
described in [SECURITY.md](SECURITY.md).

## License

[Apache-2.0](LICENSE)
