# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- README with the testnet transaction hashes for all three scenes, how to run, and what is real versus mocked.
- The demo facilitator logs requests and verify results.
- `scripts/demo.sh`: one command to set up, start and run the demo scenes on testnet. Scene 2 runs only when the Telegram variables are set.

### Fixed

- `demo/api/pay.mjs` lifts the x402 client's $1 payment cap like the MCP server does.
- The demo agent waits up to 11 minutes for a tool call, so a human approval is not cut off at the MCP SDK's 60 s default.
- `scripts/devnet.sh` waits for the signers (and the gate) to listen before starting the coordinators.
- The demo agent now runs on Linux and macOS, not only Windows.

### Added

- `demo/agent`: a scripted agent for the three demo scenes, driving the MCP server
  over stdio. `demo/api` gains `/news` (a paid route whose body carries a prompt
  injection) and the attacker's `/vip-feed` (100 USDC).
- `gate/` (Rust, `tessera-gate`): a human-approval gate in front of one Tessera
  signer. It releases a signature share over a Soroban authorization entry only
  for a payment the owner approved on Telegram (same token, payee and network,
  amount up to the approved one, single use, 10-minute window), refuses
  whole-transaction signing, and caps pending requests. Telegram by long polling;
  only the owner's button press counts.
- `@tessera-agent-pay/mcp`: `createAskHuman` opens an approval request on the
  gate and waits for the answer; enabled with `GATE_URL` and `GATE_TOKEN`.
- `scripts/devnet.sh`: `GATE=1` puts S3 behind the gate. CI runs the gate's tests
  and clippy.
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
