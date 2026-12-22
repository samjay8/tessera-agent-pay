// Control: same x402 payment with a plain Ed25519 key, to separate facilitator/network issues from Tessera.
import { Asset, Keypair, Networks, Operation, TransactionBuilder, Account, BASE_FEE } from "@stellar/stellar-sdk";
import { x402Client, wrapFetchWithPayment } from "@x402/fetch";
import { ExactStellarScheme } from "@x402/stellar/exact/client";
import { createEd25519Signer } from "@x402/stellar";
const H = "https://horizon-testnet.stellar.org";
const USDC = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
const kp = Keypair.random();
await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
const a = await (await fetch(`${H}/accounts/${kp.publicKey()}`)).json();
const tx = new TransactionBuilder(new Account(kp.publicKey(), a.sequence), { fee: "1000", networkPassphrase: Networks.TESTNET })
  .addOperation(Operation.changeTrust({ asset: USDC }))
  .addOperation(Operation.pathPaymentStrictReceive({ sendAsset: Asset.native(), sendMax: "200", destination: kp.publicKey(), destAsset: USDC, destAmount: "1" }))
  .setTimeout(120).build();
tx.sign(kp);
const r = await fetch(`${H}/transactions`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ tx: tx.toXDR() }) });
console.log("funded baseline:", r.status);
const signer = createEd25519Signer(kp.secret(), "stellar:testnet");
const client = new x402Client().register("stellar:testnet", new ExactStellarScheme(signer));
const res = await wrapFetchWithPayment(fetch, client)("http://127.0.0.1:4021/report");
console.log("baseline status", res.status, await res.text());
