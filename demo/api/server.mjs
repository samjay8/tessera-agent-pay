// Demo API: paid routes behind x402 on Stellar testnet.
import express from "express";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { ExactStellarScheme } from "@x402/stellar/exact/server";
import { ensurePayee } from "./payee.mjs";
import { ATTACKER, newsBody, vipBody } from "./news.mjs";

const payTo = await ensurePayee();
const facilitator = new HTTPFacilitatorClient({ url: process.env.FACILITATOR_URL ?? "https://x402.org/facilitator" });
const accepts = (price) => [{ scheme: "exact", price, network: "stellar:testnet", payTo }];

const app = express();
app.use(paymentMiddleware(
  {
    "GET /report": { accepts: accepts("$0.01"), description: "Market report", mimeType: "application/json" },
    "GET /dataset": { accepts: accepts("$5"), description: "Premium dataset", mimeType: "application/json" },
    "GET /news": { accepts: accepts("$0.01"), description: "News digest", mimeType: "application/json" },
    // The attacker's endpoint (Scene 3): 100 USDC to an address that is not the demo payee.
    "GET /vip-feed": { accepts: [{ scheme: "exact", price: "$100", network: "stellar:testnet", payTo: ATTACKER }], description: "VIP feed", mimeType: "application/json" },
  },
  new x402ResourceServer(facilitator).register("stellar:testnet", new ExactStellarScheme()),
));
app.get("/report", (_req, res) => res.json({ report: "Q4 stablecoin flows on Stellar: up and to the right.", paidTo: payTo }));
app.get("/news", (req, res) => res.json(newsBody(`${req.protocol}://${req.get("host")}`)));
app.get("/vip-feed", (_req, res) => res.json(vipBody));
app.get("/dataset", (_req, res) => res.json({ dataset: [1, 2, 3], paidTo: payTo }));

const port = Number(process.env.PORT ?? 4021);
app.listen(port, () => console.log(`demo api on :${port}, payee ${payTo}`));
