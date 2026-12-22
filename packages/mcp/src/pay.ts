import { PolicyRefusedError, SignersUnavailableError, formatRefusals } from "@tessera-agent-pay/tessera-x402";
import type { History, HistoryEntry } from "./history.js";

const USDC_DECIMALS = 7n;

export interface PayRequest {
  url: string;
  method?: "GET" | "POST";
  body?: string;
  /** Highest price, in USDC ("0.05"), the agent accepts for this call. */
  maxPrice: string;
  /** Why the agent is buying; kept in the history for the owner. */
  reason: string;
}

export type PayResult =
  | { outcome: "free"; status: number; body: string; truncated: boolean }
  | { outcome: "paid"; status: number; body: string; truncated: boolean; paid: string; txHash?: string; payee?: string; route: "auto" }
  | { outcome: "refused"; stage: "price" | "policy" | "unsupported" | "unavailable"; reasons: string[] }
  | { outcome: "error"; message: string };

export interface PayDeps {
  /** Plain fetch, used to read the 402 challenge without paying. */
  fetch: typeof globalThis.fetch;
  /** Fetch that answers a 402 by paying through the Tessera group. */
  payingFetch: typeof globalThis.fetch;
  history: History;
  maxBodyBytes?: number;
}

interface Accept { scheme: string; network: string; amount: string; asset: string; payTo: string }

/** "0.05" -> 500000n (7 decimals). Throws on anything that is not a plain decimal. */
export function usdcToUnits(v: string): bigint {
  const m = /^(\d+)(?:\.(\d{1,7}))?$/.exec(v.trim());
  if (!m) throw new Error(`not a USDC amount: ${v}`);
  return BigInt(m[1]!) * 10n ** USDC_DECIMALS + BigInt((m[2] ?? "").padEnd(7, "0"));
}

export function unitsToUsdc(u: bigint): string {
  const s = u.toString().padStart(8, "0");
  return `${s.slice(0, -7)}.${s.slice(-7)}`.replace(/\.?0+$/, "") || "0";
}

function readChallenge(res: Response): Accept[] {
  const h = res.headers.get("payment-required");
  if (!h) return [];
  try {
    const j = JSON.parse(Buffer.from(h, "base64").toString("utf8")) as { accepts?: Accept[] };
    return j.accepts ?? [];
  } catch {
    return [];
  }
}

function findError<T extends Error>(e: unknown, ctor: new (...a: never[]) => T): T | undefined {
  for (let cur: unknown = e, i = 0; cur && i < 6; i++, cur = (cur as { cause?: unknown }).cause) {
    if (cur instanceof ctor) return cur;
  }
  return undefined;
}

async function readBody(res: Response, max: number): Promise<{ body: string; truncated: boolean }> {
  const text = await res.text();
  return text.length > max ? { body: text.slice(0, max), truncated: true } : { body: text, truncated: false };
}

export async function payAndFetch(deps: PayDeps, req: PayRequest): Promise<PayResult> {
  const max = deps.maxBodyBytes ?? 8_000;
  const record = (e: Omit<HistoryEntry, "time" | "url" | "reason">) =>
    deps.history.add({ time: new Date().toISOString(), url: req.url, reason: req.reason, ...e });

  let maxUnits: bigint;
  try {
    maxUnits = usdcToUnits(req.maxPrice);
    const u = new URL(req.url);
    if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("only http(s) URLs");
  } catch (e) {
    return { outcome: "error", message: (e as Error).message };
  }
  const init: RequestInit = { method: req.method ?? "GET", ...(req.body !== undefined ? { body: req.body } : {}) };

  try {
    const probe = await deps.fetch(req.url, init);
    if (probe.status !== 402) {
      const { body, truncated } = await readBody(probe, max);
      record({ outcome: "free", status: probe.status });
      return { outcome: "free", status: probe.status, body, truncated };
    }

    // Only a real 402 challenge triggers payment; nothing in a response body does.
    const accept = readChallenge(probe).find((a) => a.scheme === "exact" && a.network === "stellar:testnet");
    if (!accept) {
      const reasons = ["the API asks for a payment method this wallet does not support (need exact on stellar:testnet)"];
      record({ outcome: "refused", stage: "unsupported", reasons });
      return { outcome: "refused", stage: "unsupported", reasons };
    }
    const price = BigInt(accept.amount);
    if (price > maxUnits) {
      const reasons = [`price ${unitsToUsdc(price)} USDC is above max_price ${req.maxPrice}`];
      record({ outcome: "refused", stage: "price", reasons, amount: unitsToUsdc(price), payee: accept.payTo });
      return { outcome: "refused", stage: "price", reasons };
    }

    const res = await deps.payingFetch(req.url, init);
    if (res.status === 402) {
      const reasons = [`payment was not accepted by the API (HTTP 402)`];
      record({ outcome: "refused", stage: "unavailable", reasons, amount: unitsToUsdc(price), payee: accept.payTo });
      return { outcome: "refused", stage: "unavailable", reasons };
    }
    const { body, truncated } = await readBody(res, max);
    let txHash: string | undefined;
    const pr = res.headers.get("payment-response");
    if (pr) {
      try { txHash = (JSON.parse(Buffer.from(pr, "base64").toString("utf8")) as { transaction?: string }).transaction; } catch { /* header is informational */ }
    }
    record({ outcome: "paid", status: res.status, amount: unitsToUsdc(price), payee: accept.payTo, route: "auto", ...(txHash ? { txHash } : {}) });
    return { outcome: "paid", status: res.status, body, truncated, paid: unitsToUsdc(price), ...(txHash ? { txHash } : {}), payee: accept.payTo, route: "auto" };
  } catch (e) {
    const refused = findError(e, PolicyRefusedError);
    if (refused) {
      const reasons = formatRefusals(refused.refusals).split(" | ");
      record({ outcome: "refused", stage: "policy", reasons });
      return { outcome: "refused", stage: "policy", reasons };
    }
    if (findError(e, SignersUnavailableError)) {
      const reasons = ["not enough signers are reachable to sign"];
      record({ outcome: "refused", stage: "unavailable", reasons });
      return { outcome: "refused", stage: "unavailable", reasons };
    }
    const message = (e as Error).message;
    record({ outcome: "error", message });
    return { outcome: "error", message };
  }
}
