import { describe, expect, it, vi } from "vitest";
import { createAskHuman } from "../src/approval.js";

const ask = { url: "https://api.test/dataset", amount: "5", asset: "CASSET", payee: "GPAYEE", reason: "buy the dataset" };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

function gate(statuses: string[], create = () => json(201, { id: "abc", status: "pending" })) {
  let polls = 0;
  let clock = 0;
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    if (init?.method === "POST") return create();
    return json(200, { id: "abc", status: statuses[Math.min(polls++, statuses.length - 1)] });
  });
  const run = createAskHuman({
    gateUrl: "http://gate:7423/",
    gateToken: "gate-tok",
    timeoutMs: 10_000,
    pollMs: 1000,
    fetch: fetch as never,
    sleep: async (ms) => { clock += ms; },
    now: () => clock,
  });
  return { run, calls, fetch };
}

describe("createAskHuman", () => {
  it("opens a request in token units and resolves when the owner approves", async () => {
    const g = gate(["pending", "pending", "approved"]);
    await expect(g.run(ask)).resolves.toBeUndefined();
    const post = g.calls[0]!;
    expect(post.url).toBe("http://gate:7423/gate/requests");
    expect((post.init!.headers as Record<string, string>).authorization).toBe("Bearer gate-tok");
    expect(JSON.parse(post.init!.body as string)).toMatchObject({ token: "CASSET", payee: "GPAYEE", amount: "50000000", symbol: "USDC" });
    expect(g.calls).toHaveLength(4);
  });

  it("rejects with a reason when the owner denies", async () => {
    await expect(gate(["pending", "denied"]).run(ask)).rejects.toThrow("the owner denied it");
  });

  it("rejects when the request expires", async () => {
    await expect(gate(["pending", "expired"]).run(ask)).rejects.toThrow("expired");
  });

  it("gives up when the owner never answers", async () => {
    await expect(gate(["pending"]).run(ask)).rejects.toThrow("did not answer in time");
  });

  it("explains a flooded or rejecting gate", async () => {
    await expect(gate([], () => json(429, { error: "x" })).run(ask)).rejects.toThrow("too many");
    await expect(gate([], () => json(400, { error: "bad payee" })).run(ask)).rejects.toThrow("bad payee");
  });

  it("fails closed when the gate is unreachable", async () => {
    const run = createAskHuman({ gateUrl: "http://gate", gateToken: "t", fetch: (async () => { throw new Error("ECONNREFUSED"); }) as never });
    await expect(run(ask)).rejects.toThrow("not reachable");
  });

  it("keeps waiting through a missed poll", async () => {
    let n = 0;
    let clock = 0;
    const fetch = vi.fn(async (_u: unknown, init?: RequestInit) => {
      if (init?.method === "POST") return json(201, { id: "abc" });
      if (n++ === 0) throw new Error("blip");
      return json(200, { status: "approved" });
    });
    const run = createAskHuman({ gateUrl: "http://g", gateToken: "t", fetch: fetch as never, sleep: async (ms) => { clock += ms; }, now: () => clock, pollMs: 100 });
    await expect(run(ask)).resolves.toBeUndefined();
  });
});
