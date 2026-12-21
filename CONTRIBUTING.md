# Contributing

## Setup

```sh
git clone https://github.com/samjay8/tessera-agent-pay && cd tessera-agent-pay
npm install
npm test
```

Node 20 or later. The workspace uses npm workspaces (`packages/*`).

## Before you open a PR

```sh
npm run typecheck
npm test
npm run build
```

## Ground rules

- **One change, one PR**, linked to its issue with `Closes #N`.
- **Never implement cryptography here.** Signing is Tessera's (FROST via
  audited crates); verification uses `@stellar/stellar-sdk`. Glue code is fine;
  new primitives are not.
- **The signers are the enforcement point.** Anything in this repo that checks a
  limit (the router's pre-check, `max_price`) is an optimisation or a UX
  improvement. Never weaken a signer policy to make a demo pass.
- **Deny by default.** A new check refuses when misconfigured, and comes with
  tests for both the approve and refuse paths.
- **No secrets in the repo**: no share files, passphrases, bot tokens or
  coordinator tokens, not even testnet ones.
- **Keep Tessera's wire formats.** Talk to tessera-coordinator only through its
  [OpenAPI](https://github.com/Use-Tessera/tessera-coordinator/blob/main/api/openapi.yaml)
  and to signers only through `tessera/signer/v1`.

## Commit messages

[Conventional Commits](https://www.conventionalcommits.org): `feat(x402): …`,
`fix(router): …`, `docs: …`.
