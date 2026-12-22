import { describe, expect, it, vi } from "vitest";
import { createRouter, loadLimits, spendFromHistory, type Spend } from "../src/router.js";
import { payAndFetch, unitsToUsdc, usdcToUnits } from "../src/pay.js";
import { createHistory } from "../src/history.js";

const USDC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const dir = new URL("../../../demo/policies/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const limits = () => ({
  s1: loadLimits("S1", `${dir}s1-ceiling.toml`, USDC),
  s2: loadLimits("S2", `${dir}s2-auto.toml`, USDC),
  s3: loadLimits("S3", `${dir}s3-human.toml`, USDC),
});
const U = usdcToUnits;
function router(spend: Spend[] = []) {
  return createRouter({ ...limits(), spend: () => spend, now: () => 1_000_000_000_000, fmt: unitsToUsdc });
}
const ago = (ms: number, amount: string, route: "auto" | "human"): Spend => ({ time: 1_000_000_000_000 - ms, amount: U(amount), route });

describe("loadLimits", () => {
  it("reads the demo policies", () => {
    const l = limits();
    expect(l.s1).toMatchObject({ perTx: U("50"), perHour: U("50"), perDay: U("100") });
    expect(l.s2).toMatchObject({ perTx: U("2"), perHour: U("5"), perDay: U("20") });
  });
});

describe("router", () => {
  it("auto: within the auto budget", () => {
    expect(router().decide(U("0.01"), USDC, "GP").route).toBe("auto");
  });
  it("human: over S2's per-transaction cap but within S1's ceiling", () => {
    expect(router().decide(U("5"), USDC, "GP").route).toBe("human");
  });
  it("refused: over S1's ceiling, with S1's reasons (T6)", () => {
    const d = router().decide(U("100"), USDC, "GP");
    expect(d.route).toBe("refused");
    expect(d.reasons.join()).toMatch(/S1.*more than per_transaction 50/);
  });
  it("refused: asset the group may not spend", () => {
    expect(router().decide(U("1"), "CSOMEOTHERTOKEN", "GP").route).toBe("refused");
  });
  it("T7: the sixth 1-USDC call in an hour goes to human (S2 per_hour 5)", () => {
    const spent = [1, 2, 3, 4, 5].map((i) => ago(i * 60_000, "1", "auto"));
    expect(router(spent.slice(0, 4)).decide(U("1"), USDC, "GP").route).toBe("auto");
    expect(router(spent).decide(U("1"), USDC, "GP").route).toBe("human");
  });
  it("auto spend older than an hour no longer counts against S2's hour", () => {
    const old = [1, 2, 3, 4, 5].map((i) => ago(3_600_000 + i * 60_000, "1", "auto"));
    expect(router(old).decide(U("1"), USDC, "GP").route).toBe("auto");
  });
  it("human payments count against S1's ceiling but not S2's budget", () => {
    const h = [ago(60_000, "40", "human")];
    expect(router(h).decide(U("1"), USDC, "GP").route).toBe("auto");
    expect(router(h).decide(U("20"), USDC, "GP").route).toBe("refused"); // S1 per_hour 50: 40 + 20
  });
});

describe("spendFromHistory", () => {
  it("only counts paid entries with a route", () => {
    const s = spendFromHistory([
      { time: "2026-12-23T10:00:00Z", url: "u", reason: "r", outcome: "paid", amount: "0.01", route: "auto" },
      { time: "2026-12-23T10:00:00Z", url: "u", reason: "r", outcome: "refused" },
    ]);
    expect(s).toEqual([{ time: Date.parse("2026-12-23T10:00:00Z"), amount: U("0.01"), route: "auto" }]);
  });
});

describe("payAndFetch with a router", () => {
  const challenge = (amount: string) =>
    new Response("{}", { status: 402, headers: { "payment-required": Buffer.from(JSON.stringify({ accepts: [{ scheme: "exact", network: "stellar:testnet", amount, asset: USDC, payTo: "GP" }] })).toString("base64") } });
  const ok = () => new Response("paid", { status: 200 });
  const base = (amount: string, extra: object = {}) => {
    const pf = vi.fn(async () => ok());
    return { pf, deps: { fetch: vi.fn(async () => challenge(amount)), payingFetch: () => pf, router: router(), history: createHistory(), ...extra } as never };
  };
  const req = { url: "https://api.test/x", maxPrice: "10", reason: "t" };

  it("refuses over-ceiling asks locally, without a signing session (T6)", async () => {
    const { pf, deps } = base("1000000000");
    const r = await payAndFetch(deps, { ...req, maxPrice: "1000" });
    expect(r).toMatchObject({ outcome: "refused", stage: "policy" });
    expect(pf).not.toHaveBeenCalled();
  });
  it("without approval set up, the human route is not taken", async () => {
    const { pf, deps } = base("50000000");
    expect(await payAndFetch(deps, req)).toMatchObject({ outcome: "refused", stage: "needs_approval" });
    expect(pf).not.toHaveBeenCalled();
  });
  it("T3/T4: human route pays only after approval; a denial runs no signing session", async () => {
    const approve = base("50000000", { askHuman: vi.fn(async () => {}) });
    expect(await payAndFetch(approve.deps, req)).toMatchObject({ outcome: "paid", route: "human" });
    const deny = base("50000000", { askHuman: vi.fn(async () => { throw new Error("denied"); }) });
    expect(await payAndFetch(deny.deps, req)).toMatchObject({ outcome: "refused", stage: "needs_approval" });
    expect(deny.pf).not.toHaveBeenCalled();
  });
});
