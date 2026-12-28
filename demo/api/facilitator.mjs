// Self-hosted x402 facilitator for Stellar testnet (verify + settle + supported).
// Used because the public x402.org facilitator's fee ceiling (50,000 stroops) rejects
// every Stellar payment at current testnet resource fees (see PROGRESS.md, M1).
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import express from "express";
import { Keypair } from "@stellar/stellar-sdk";
import { x402Facilitator } from "@x402/core/facilitator";
import { createEd25519Signer } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/facilitator";

const FILE = new URL("./state/facilitator.json", import.meta.url);
let secret;
if (existsSync(FILE)) secret = JSON.parse(readFileSync(FILE, "utf8")).secret;
else {
  const kp = Keypair.random();
  const r = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
  if (!r.ok) throw new Error(`friendbot ${r.status}`);
  mkdirSync(new URL("./state/", import.meta.url), { recursive: true });
  writeFileSync(FILE, JSON.stringify({ public: kp.publicKey(), secret: kp.secret() }), { mode: 0o600 });
  secret = kp.secret();
}
const signer = createEd25519Signer(secret, "stellar:testnet");
const facilitator = new x402Facilitator().register(
  "stellar:testnet",
  new ExactStellarScheme([signer], { maxTransactionFeeStroops: Number(process.env.MAX_FEE_STROOPS ?? 2_000_000) }),
);

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use((req, res, next) => {
  const t = Date.now();
  res.on("finish", () => console.log(`${req.method} ${req.path} -> ${res.statusCode} (${Date.now() - t} ms)`));
  next();
});
app.get("/supported", (_req, res) => res.json(facilitator.getSupported()));
app.post("/verify", async (req, res) => {
  try { const out = await facilitator.verify(req.body.paymentPayload, req.body.paymentRequirements); console.log("verify", JSON.stringify(out)); res.json(out); }
  catch (e) { console.error("verify", e); res.status(400).json({ isValid: false, invalidReason: String(e?.message ?? e) }); }
});
app.post("/settle", async (req, res) => {
  try {
    const out = await facilitator.settle(req.body.paymentPayload, req.body.paymentRequirements);
    console.log("settle", JSON.stringify(out));
    res.json(out);
  } catch (e) { console.error("settle", e); res.status(400).json({ success: false, errorReason: String(e?.message ?? e) }); }
});
const port = Number(process.env.FACILITATOR_PORT ?? 4022);
app.listen(port, () => console.log(`facilitator on :${port}, fee payer ${signer.address}`));
