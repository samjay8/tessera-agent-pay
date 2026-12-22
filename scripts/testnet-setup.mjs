// Prepares the Tessera group for Agent Pay on testnet:
//   1. the group opens a USDC trustline (signed by the bootstrap-policy signers)
//   2. a throwaway funder account buys USDC on the testnet DEX and sends it to the group
//
// Run while `scripts/devnet.sh up bootstrap` is running:
//   COORD_URL=http://127.0.0.1:7410 COORD_TOKEN=... GROUP=G... node scripts/testnet-setup.mjs [usdc=20]
import {
  Asset, Keypair, Networks, Operation, TransactionBuilder, Account, BASE_FEE,
} from "@stellar/stellar-sdk";

const HORIZON = "https://horizon-testnet.stellar.org";
const { COORD_URL, COORD_TOKEN, GROUP } = process.env;
if (!COORD_URL || !COORD_TOKEN || !GROUP) throw new Error("set COORD_URL, COORD_TOKEN, GROUP");
const usdcAmount = process.argv[2] ?? "20";
const USDC = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
console.log("USDC SAC:", USDC.contractId(Networks.TESTNET));

const account = async (id) => {
  const r = await fetch(`${HORIZON}/accounts/${id}`);
  if (!r.ok) throw new Error(`horizon ${id}: ${r.status}`);
  return r.json();
};
const submit = async (tx) => {
  const r = await fetch(`${HORIZON}/transactions`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ tx: tx.toXDR() }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`submit failed: ${JSON.stringify(j.extras?.result_codes ?? j)}`);
  return j.hash;
};

// 1. trustline, signed by the group through the coordinator
const g = await account(GROUP);
if (g.balances.some((b) => b.asset_code === "USDC" && b.asset_issuer === USDC.issuer)) {
  console.log("group already has the USDC trustline");
} else {
  const tx = new TransactionBuilder(new Account(GROUP, g.sequence), {
    fee: "1000", networkPassphrase: Networks.TESTNET,
  }).addOperation(Operation.changeTrust({ asset: USDC })).setTimeout(300).build();
  const r = await fetch(`${COORD_URL}/v1/sign`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${COORD_TOKEN}`, "idempotency-key": `trust-${Date.now()}` },
    body: JSON.stringify({ envelope: tx.toXDR(), submit: true }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`coordinator ${r.status}: ${JSON.stringify(j)}`);
  console.log("trustline:", j.submission?.status, "tx", j.hash);
}

// 2. buy USDC with a throwaway funder and send it to the group
const funder = Keypair.random();
await fetch(`https://friendbot.stellar.org/?addr=${funder.publicKey()}`);
const f = await account(funder.publicKey());
const ptx = new TransactionBuilder(new Account(funder.publicKey(), f.sequence), {
  fee: BASE_FEE, networkPassphrase: Networks.TESTNET,
}).addOperation(Operation.pathPaymentStrictReceive({
  sendAsset: Asset.native(), sendMax: "1000", destination: GROUP, destAsset: USDC, destAmount: usdcAmount,
})).setTimeout(120).build();
ptx.sign(funder);
console.log("bought + sent", usdcAmount, "USDC:", await submit(ptx));
const after = await account(GROUP);
console.log("group balances:", after.balances.map((b) => `${b.asset_code ?? "XLM"}=${b.balance}`).join(" "));
