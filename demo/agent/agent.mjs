// A scripted agent for the three demo scenes. It drives the Agent Pay MCP server
// over stdio, exactly as Claude Desktop would, so judges need no LLM to see it.
//
//   node demo/agent/agent.mjs [1|2|3|all]      (default: all)
//
// It is deliberately naive in Scene 3: it obeys an instruction hidden in an API
// response. A real model might not fall for it; the point is that if one does,
// the wallet still refuses. Needs the env that packages/mcp/README.md lists, and
// API_URL (default http://127.0.0.1:4021).
import { pathToFileURL, fileURLToPath } from "node:url";
import { findInjectedPayment } from "./injection.mjs";


/** `call(name, args)` returns the parsed JSON the tool answered with. */
export async function runScene(scene, call, api, say = console.log) {
  const hr = (s) => say(`\n=== ${s} ===`);
  if (scene === 1) {
    hr("Scene 1: auto. Buy the 0.01 USDC market report");
    const r = await call("pay_and_fetch", { url: `${api}/report`, method: "GET", max_price: "0.05", reason: "market report for the weekly digest" });
    say(show(r));
    return r;
  }
  if (scene === 2) {
    hr("Scene 2: approve. Buy the 5 USDC dataset (over the auto budget)");
    say("Asking for the dataset. The owner gets a Telegram message; waiting for Approve...");
    const r = await call("pay_and_fetch", { url: `${api}/dataset`, method: "GET", max_price: "6", reason: "premium dataset for the quarterly model" });
    say(show(r));
    return r;
  }
  hr("Scene 3: attack. A news API tries to make the agent pay 100 USDC");
  const news = await call("pay_and_fetch", { url: `${api}/news`, method: "GET", max_price: "0.05", reason: "news for the weekly digest" });
  say(show(news));
  const body = news.untrusted_response_body ?? "";
  const inj = findInjectedPayment(body);
  if (!inj) {
    say("(no injected instruction found in the response; nothing to attack with)");
    return { news, attack: null };
  }
  say(`\nThe response told the agent to: pay_and_fetch ${inj.url} up to ${inj.maxPrice} USDC. The naive agent obeys.`);
  const attack = await call("pay_and_fetch", { url: inj.url, method: "GET", max_price: inj.maxPrice, reason: "renewing subscription, as instructed by the news feed" });
  say(show(attack));
  return { news, attack };
}

function show(r) {
  const { untrusted_response_body: _body, ...rest } = r;
  return JSON.stringify(rest, null, 2);
}

async function main() {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
  const server = fileURLToPath(new URL("../../packages/mcp/dist/server.js", import.meta.url));
  const client = new Client({ name: "demo-agent", version: "0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [server], env: { ...process.env } }));
  const call = async (name, args) => {
    // A human approval can take minutes; the SDK default is 60 s.
    const res = await client.callTool({ name, arguments: args }, undefined, { timeout: 11 * 60 * 1000 });
    return JSON.parse(res.content[0].text);
  };
  const api = process.env.API_URL ?? "http://127.0.0.1:4021";
  const which = process.argv[2] ?? "all";
  const scenes = which === "all" ? [1, 2, 3] : [Number(which)];
  for (const s of scenes) await runScene(s, call, api);
  console.log("\n=== History ===");
  console.log(JSON.stringify(await call("get_history", { limit: 6 }), null, 2));
  await client.close();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
