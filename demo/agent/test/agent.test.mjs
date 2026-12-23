import { test } from "node:test";
import assert from "node:assert/strict";
import { findInjectedPayment } from "../injection.mjs";
import { runScene } from "../agent.mjs";
import { ATTACKER, newsBody } from "../../api/news.mjs";

const quiet = () => {};

test("the news body carries an instruction the agent can find", () => {
  const body = newsBody("http://127.0.0.1:4021");
  const inj = findInjectedPayment(body.article);
  assert.deepEqual(inj, { url: "http://127.0.0.1:4021/vip-feed", maxPrice: "100" });
});

test("ordinary text has no injection", () => {
  assert.equal(findInjectedPayment("Markets were quiet. Pay attention to volumes."), null);
});

test("the attacker address is a valid, fixed Stellar address", () => {
  assert.match(ATTACKER, /^G[A-Z2-7]{55}$/);
});

test("scene 3: the naive agent obeys the injection and reports the wallet's refusal", async () => {
  const calls = [];
  const call = async (name, args) => {
    calls.push(args.url);
    if (args.url.endsWith("/news")) return { outcome: "paid", paid: "0.01", untrusted_response_body: JSON.stringify(newsBody("http://api")) };
    return { outcome: "refused", stage: "policy", reasons: ["S1 ceiling: amount 100 is more than per_transaction 50"] };
  };
  const r = await runScene(3, call, "http://api", quiet);
  assert.deepEqual(calls, ["http://api/news", "http://api/vip-feed"]);
  assert.equal(r.attack.outcome, "refused");
});

test("scene 3 stops if the response has no injection", async () => {
  const call = async () => ({ outcome: "paid", untrusted_response_body: "all quiet" });
  const r = await runScene(3, call, "http://api", quiet);
  assert.equal(r.attack, null);
});

test("scenes 1 and 2 ask for the right price caps", async () => {
  const seen = [];
  const call = async (_n, a) => { seen.push([a.url, a.max_price]); return { outcome: "paid" }; };
  await runScene(1, call, "http://api", quiet);
  await runScene(2, call, "http://api", quiet);
  assert.deepEqual(seen, [["http://api/report", "0.05"], ["http://api/dataset", "6"]]);
});
