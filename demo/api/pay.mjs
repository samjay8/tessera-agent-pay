// Pays a 402 route with the Tessera group as the wallet. No key in this process.
import { x402Client, wrapFetchWithPayment } from "@x402/fetch";
import { ExactStellarScheme } from "@x402/stellar/exact/client";
import { createTesseraSigner } from "@tessera-agent-pay/tessera-x402";

const { COORD_URL, COORD_TOKEN, GROUP } = process.env;
const url = process.argv[2] ?? "http://127.0.0.1:4021/report";
const signer = createTesseraSigner({
  address: GROUP,
  coordinator: { url: COORD_URL, token: COORD_TOKEN },
  onSigned: (i) => console.log("signed by", i.signers.length, "signers, session", i.session),
});
const client = new x402Client().register("stellar:testnet", new ExactStellarScheme(signer));
// The x402 client caps a payment at $1 by default; the signers' policies are the real limit.
client.setSpendControls({ maxAmountPerPayment: "$50" });
const pay = wrapFetchWithPayment(fetch, client);
const res = await pay(url);
console.log("status", res.status);
console.log("payment-response:", res.headers.get("payment-response") ?? res.headers.get("x-payment-response"));
console.log(await res.text());
