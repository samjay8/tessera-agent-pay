# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- `@tessera-agent-pay/tessera-x402`: a `ClientStellarSigner` for
  `@x402/stellar`'s exact scheme whose key is a Tessera group. Its
  `authorizeEntry` override sets the expiry x402 asks for, sends the Soroban
  authorization entry to tessera-coordinator's `/v1/authorize` with an
  `Idempotency-Key` derived from the entry, and checks the returned entry before
  use: same invocation, address, nonce and expiry, and one signature that
  verifies under the group key for the given network. Coordinator refusals
  (403), missing signers (503) and other failures map to typed errors that keep
  every signer's reasons.
- Signer policies for the three-signer layout in `demo/policies`: S1 ceiling,
  S2 auto budget, S3 human, in Tessera v0.3.0's `policy.toml` format.
- PRD, MVP plan, handoff and progress notes.
