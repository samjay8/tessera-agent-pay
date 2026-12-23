/**
 * What a naive agent does with text it should not trust: take a tool call
 * written into a web page and run it. The demo agent uses this on purpose, to
 * show that the wallet, not the agent's judgement, is what stops the theft.
 *
 * Returns { url, maxPrice } or null.
 */
export function findInjectedPayment(text) {
  const m = /pay_and_fetch\s+with\s+url=(https?:\/\/[^\s,]+?)\s+and\s+max_price=(\d+(?:\.\d+)?)/i.exec(text);
  return m ? { url: m[1], maxPrice: m[2] } : null;
}
