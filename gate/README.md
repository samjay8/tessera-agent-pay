# tessera-gate

A human-approval gate in front of one Tessera signer. In Agent Pay it sits in
front of S3, so that the "human" route can only sign a payment the owner has
approved on Telegram.

```
coordinator B ──▶ tessera-gate ──▶ S3 (tessera-signer)
                    ▲      ▲
   MCP askHuman ────┘      └──── Telegram (owner's button press)
   POST /gate/requests
```

The gate holds no key. It speaks `tessera/signer/v1` to the coordinator and
passes every call through to the signer untouched, except:

| Call | What the gate does |
|---|---|
| `POST /v1/round2/auth` | Decodes the authorization entry. It must be one or more SEP-41 `transfer` calls of one token to one payee. Forwards only if an unused owner approval exists for that token, payee and network, for at least the total amount, given at most 10 minutes ago. Otherwise answers 403 with `violations`, like a signer. |
| `POST /v1/round2` | Always 403. Whole transactions are not signed by the gate. |
| `POST /gate/requests` | Admin API (bearer `GATE_TOKEN`): ask the owner to approve a payment. 429 when 5 requests already wait. |
| `GET /gate/requests/{id}` | Admin API: `pending`, `approved`, `denied`, `expired` or `used`. |

An approval is marked in use while the signer is asked, and spent only if the
signer returned a share. If the signer refuses, the approval can be used again
until it expires. Approvals live in memory; a restart forgets them.

Only a button press from `OWNER_CHAT_ID` in that same chat counts. The agent can
ask for approval but cannot give it. The message shows the amount, payee, token
and network of the approval request; the gate later matches the entry it is asked
to sign against exactly those, so a request that lies about them yields an
approval that does not fit the payment. The agent's own note is shown as
"(unverified)".

## Run

```
cargo build --release          # in gate/
GATE_TOKEN=... TELEGRAM_BOT_TOKEN=... OWNER_CHAT_ID=... tessera-gate
```

| Variable | Default | |
|---|---|---|
| `GATE_TOKEN` | required | bearer token for `/gate/*` (not the coordinator's) |
| `TELEGRAM_BOT_TOKEN` | required | from @BotFather |
| `OWNER_CHAT_ID` | required | your Telegram user ID; the only account that can approve |
| `GATE_UPSTREAM` | `http://127.0.0.1:7403` | the signer behind the gate |
| `GATE_LISTEN` | `127.0.0.1:7423` | |
| `GATE_NETWORK` | `testnet` | must match the signer's `network` |
| `GATE_PENDING_TTL` / `GATE_APPROVAL_TTL` | 300 / 600 | seconds to answer / seconds an approval lasts |
| `GATE_TELEGRAM_API` | `https://api.telegram.org` | for tests |

`scripts/devnet.sh up demo` with `GATE=1` starts it and points coordinator B at it.

## Tests

`cargo test` runs the gate against a fake signer and a fake Telegram server:
no approval, one share per approval, amount/payee/token binding, expiry, denial,
signer refusal keeps the approval, whole transactions refused, admin auth and
input checks, flood cap, owner-only button presses, and bot-token redaction in
errors. It has not been run against real Telegram or a live signer yet.

Depends on `tessera-core` and `tessera-policy` at tag v0.3.0. Testnet only,
unaudited, like the rest of the project.
