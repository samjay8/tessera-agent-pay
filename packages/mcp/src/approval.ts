import { usdcToUnits } from "./pay.js";

export interface ApprovalOptions {
  /** Base URL of the tessera-gate admin API, e.g. http://127.0.0.1:7423 */
  gateUrl: string;
  /** Bearer token for /gate/*. Not the coordinator's token. */
  gateToken: string;
  /** How long to wait for the owner before giving up, ms. Default 5 minutes. */
  timeoutMs?: number;
  /** Poll interval, ms. Default 1500. */
  pollMs?: number;
  fetch?: typeof globalThis.fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export interface HumanAsk { url: string; amount: string; asset: string; payee: string; reason: string }

/**
 * Builds the `askHuman` hook: opens an approval request on the gate (which sends
 * it to the owner on Telegram), then waits. Resolves when the owner approves.
 * Rejects with a plain reason when they deny, time runs out, or the gate is unreachable.
 *
 * Approving here does not sign anything. The gate releases a signature share
 * only while the approval is live, and only for this token, payee and amount.
 */
export function createAskHuman(opts: ApprovalOptions): (ask: HumanAsk) => Promise<void> {
  const f = opts.fetch ?? globalThis.fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  const timeout = opts.timeoutMs ?? 300_000;
  const every = opts.pollMs ?? 1500;
  const base = opts.gateUrl.replace(/\/+$/, "");
  const headers = { authorization: `Bearer ${opts.gateToken}`, "content-type": "application/json" };

  return async (ask) => {
    let res: Response;
    try {
      res = await f(`${base}/gate/requests`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          token: ask.asset,
          payee: ask.payee,
          amount: usdcToUnits(ask.amount).toString(),
          symbol: "USDC",
          // Shown to the owner as the agent's own, unverified words.
          note: `${ask.reason} (${ask.url})`.slice(0, 200),
        }),
      });
    } catch {
      throw new Error("the approval gate is not reachable");
    }
    if (res.status === 429) throw new Error("too many approval requests are already waiting for the owner");
    if (res.status !== 201) {
      const e = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(`the gate rejected the request: ${e.error ?? res.status}`);
    }
    const { id } = (await res.json()) as { id: string };

    const deadline = now() + timeout;
    while (now() < deadline) {
      await sleep(every);
      let st: string;
      try {
        const r = await f(`${base}/gate/requests/${id}`, { headers });
        st = ((await r.json()) as { status?: string }).status ?? "unknown";
      } catch {
        continue; // a missed poll is not a decision
      }
      if (st === "approved") return;
      if (st === "denied") throw new Error("the owner denied it");
      if (st === "expired" || st === "used") throw new Error("the request expired before the owner answered");
    }
    throw new Error("the owner did not answer in time");
  };
}
