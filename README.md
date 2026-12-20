# Tessera Agent Pay

**Give an AI agent a Stellar wallet it can't drain.**

Any MCP-capable agent pays real x402 (and later MPP) APIs on Stellar from a [Tessera](https://github.com/Use-Tessera/tessera) threshold account:

- **In budget:** two policy-checking signers sign automatically.
- **Over budget, under the ceiling:** the payment waits for the owner to tap **Approve** on Telegram, which releases a third signer's share.
- **Over the ceiling:** every signer refuses on its own policy, whatever the agent, a prompt injection or the API says.

> **Status: planning.** Nothing here is built yet. This repo is being built for [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail) (20–29 Dec 2026). Testnet only, unaudited.

- [Product requirements (PRD)](docs/PRD.md)
- [MVP specification and build plan](docs/MVP.md)

## Builds on

- [Use-Tessera/tessera](https://github.com/Use-Tessera/tessera): FROST threshold signers with per-signer policy (pre-existing, same author)
- [Use-Tessera/tessera-coordinator](https://github.com/Use-Tessera/tessera-coordinator): signing sessions, `/v1/authorize`, audit log (pre-existing, same author)
- [`@x402/stellar`](https://www.npmjs.com/package/@x402/stellar): x402 exact scheme on Stellar

Only the code in this repository is new hackathon work.

## License

Apache-2.0
