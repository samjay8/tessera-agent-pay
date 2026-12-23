# @tessera-agent-pay/mcp

MCP (stdio) server that lets an agent pay x402 APIs on Stellar testnet from a
Tessera group. The agent holds no key; every payment is signed by the group's
signers, each enforcing its own policy.

Tools:

- `pay_and_fetch(url, method?, body?, max_price, reason)`: fetch; on a real HTTP 402,
  check the price against `max_price` (refused before any signing if higher), pay
  through the Tessera coordinator, return the body (marked untrusted), amount,
  tx hash and route. Signer refusals come back with each signer's reasons.
- `get_history(limit?)`: recent payments and refusals.

Environment:

| Variable | Meaning |
|---|---|
| `TESSERA_GROUP` | The group account (G…) |
| `TESSERA_COORDINATOR_URL` | Coordinator for the route, e.g. `http://127.0.0.1:7410` |
| `TESSERA_COORDINATOR_TOKEN` | Bearer token, if the coordinator needs one |
| `TESSERA_COORDINATOR_B_URL` | Coordinator for the human route (S1+S3), default `http://127.0.0.1:7411` |
| `GATE_URL`, `GATE_TOKEN` | The approval gate's admin API (default port 7423) and its bearer token. Without both, payments over the auto budget are refused as `needs_approval` |
| `AGENT_PAY_HISTORY` | History file, default `state/history.jsonl` |

Claude Desktop (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "tessera-agent-pay": {
      "command": "node",
      "args": ["/path/to/tessera-agent-pay/packages/mcp/dist/server.js"],
      "env": {
        "TESSERA_GROUP": "G…",
        "TESSERA_COORDINATOR_URL": "http://127.0.0.1:7410",
        "TESSERA_COORDINATOR_TOKEN": "…"
      }
    }
  }
}
```

Smoke test without Claude: `node scripts/mcp-smoke.mjs <url> <max_price>`.
