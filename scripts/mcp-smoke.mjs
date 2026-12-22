// Drives the MCP server over stdio like Claude Desktop would.
//   TESSERA_GROUP=G... TESSERA_COORDINATOR_URL=... TESSERA_COORDINATOR_TOKEN=... node scripts/mcp-smoke.mjs [url] [max_price]
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const url = process.argv[2] ?? "http://127.0.0.1:4021/report";
const maxPrice = process.argv[3] ?? "0.05";
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [new URL("../packages/mcp/dist/server.js", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")],
  env: { ...process.env },
});
const client = new Client({ name: "smoke", version: "0" });
await client.connect(transport);
console.log("tools:", (await client.listTools()).tools.map((t) => t.name).join(", "));
const r = await client.callTool({ name: "pay_and_fetch", arguments: { url, method: "GET", max_price: maxPrice, reason: "smoke test" } });
console.log(r.content[0].text);
const h = await client.callTool({ name: "get_history", arguments: { limit: 3 } });
console.log(h.content[0].text);
await client.close();
