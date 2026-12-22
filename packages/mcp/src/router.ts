import { readFileSync } from "node:fs";
import { parse } from "smol-toml";
import type { HistoryEntry } from "./history.js";

export type Route = "auto" | "human";
export type Decision =
  | { route: Route; reasons: [] }
  | { route: "refused"; reasons: string[] };

/** The spending limits of one signer's policy, in token base units (bigint). */
export interface SignerLimits {
  name: string;
  contract: string;
  perTx: bigint;
  perHour?: bigint;
  perDay?: bigint;
  /** If set, payments may only go to these accounts. */
  destinations?: string[];
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function units(v: unknown, decimals: number): bigint | undefined {
  if (v === undefined) return undefined;
  const m = /^(\d+)(?:\.(\d+))?$/.exec(String(v));
  if (!m || (m[2]?.length ?? 0) > decimals) throw new Error(`bad amount in policy: ${String(v)}`);
  return BigInt(m[1]!) * 10n ** BigInt(decimals) + BigInt((m[2] ?? "").padEnd(decimals, "0") || "0");
}

/** Reads the `[[token]]` limits (and `[destinations]`) of a signer policy file. */
export function loadLimits(name: string, path: string, contract: string): SignerLimits {
  const p = parse(readFileSync(path, "utf8")) as {
    token?: { contract: string; per_transaction: string; per_hour?: string; per_day?: string; decimals?: number }[];
    destinations?: { allow?: string[] };
  };
  const t = p.token?.find((x) => x.contract === contract);
  if (!t) throw new Error(`${name}: policy ${path} has no [[token]] for ${contract}`);
  const d = t.decimals ?? 7;
  const out: SignerLimits = { name, contract, perTx: units(t.per_transaction, d)! };
  const hour = units(t.per_hour, d);
  const day = units(t.per_day, d);
  if (hour !== undefined) out.perHour = hour;
  if (day !== undefined) out.perDay = day;
  if (p.destinations?.allow) out.destinations = p.destinations.allow;
  return out;
}

export interface Spend { time: number; amount: bigint; route: Route }

/** Spend the router has seen: paid history entries, with amounts back in base units. */
export function spendFromHistory(entries: HistoryEntry[]): Spend[] {
  return entries
    .filter((e) => e.outcome === "paid" && e.amount && e.route)
    .map((e) => ({ time: Date.parse(e.time), amount: units(e.amount, 7)!, route: e.route! }));
}

function total(spends: Spend[], now: number, window: number, routes: Route[]): bigint {
  return spends
    .filter((s) => now - s.time < window && routes.includes(s.route))
    .reduce((a, s) => a + s.amount, 0n);
}

/** Why `l`'s policy would refuse `amount` to `payTo`, given what it has already approved. */
export function refusalsFor(l: SignerLimits, amount: bigint, asset: string, payTo: string, spent: (window: number) => bigint, fmt: (u: bigint) => string): string[] {
  const r: string[] = [];
  if (asset !== l.contract) r.push(`${l.name}: asset ${asset} is not allowed`);
  if (amount > l.perTx) r.push(`${l.name}: ${fmt(amount)} is more than per_transaction ${fmt(l.perTx)}`);
  if (l.perHour !== undefined && spent(HOUR) + amount > l.perHour) r.push(`${l.name}: would bring 1h spend to ${fmt(spent(HOUR) + amount)}, more than per_hour ${fmt(l.perHour)}`);
  if (l.perDay !== undefined && spent(DAY) + amount > l.perDay) r.push(`${l.name}: would bring 24h spend to ${fmt(spent(DAY) + amount)}, more than per_day ${fmt(l.perDay)}`);
  if (l.destinations && !l.destinations.includes(payTo)) r.push(`${l.name}: ${payTo} is not an allowed destination`);
  return r;
}

export interface RouterOptions {
  s1: SignerLimits;
  s2: SignerLimits;
  s3: SignerLimits;
  /** Everything paid so far; S1 sees every payment, S2 only auto ones, S3 only human ones. */
  spend: () => Spend[];
  now?: () => number;
  fmt: (u: bigint) => string;
}

/**
 * Chooses the route before anything is signed. A signer counts spend when it
 * approves, so trying route A and retrying on B after S2 refused could count S1's
 * approval twice; deciding first avoids that. The signers still enforce their
 * own policies: this only picks the route and explains refusals early.
 */
export function createRouter(o: RouterOptions) {
  return {
    decide(amount: bigint, asset: string, payTo: string): Decision {
      const now = (o.now ?? Date.now)();
      const all = o.spend();
      const seen = (routes: Route[]) => (w: number) => total(all, now, w, routes);
      const s1 = refusalsFor(o.s1, amount, asset, payTo, seen(["auto", "human"]), o.fmt);
      if (s1.length) return { route: "refused", reasons: s1 };
      const s2 = refusalsFor(o.s2, amount, asset, payTo, seen(["auto"]), o.fmt);
      if (!s2.length) return { route: "auto", reasons: [] };
      const s3 = refusalsFor(o.s3, amount, asset, payTo, seen(["human"]), o.fmt);
      if (s3.length) return { route: "refused", reasons: s3 };
      return { route: "human", reasons: [] };
    },
  };
}
export type Router = ReturnType<typeof createRouter>;
