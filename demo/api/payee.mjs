// Creates (once) the demo API's payee account: funded, with a USDC trustline.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { Asset, Keypair, Networks, Operation, TransactionBuilder, Account } from "@stellar/stellar-sdk";

const HORIZON = "https://horizon-testnet.stellar.org";
const FILE = new URL("./state/payee.json", import.meta.url);
const USDC = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");

export async function ensurePayee() {
  if (existsSync(FILE)) return JSON.parse(readFileSync(FILE, "utf8")).public;
  const kp = Keypair.random();
  const r = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
  if (!r.ok) throw new Error(`friendbot ${r.status}`);
  const acct = await (await fetch(`${HORIZON}/accounts/${kp.publicKey()}`)).json();
  const tx = new TransactionBuilder(new Account(kp.publicKey(), acct.sequence), { fee: "1000", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.changeTrust({ asset: USDC })).setTimeout(120).build();
  tx.sign(kp);
  const s = await fetch(`${HORIZON}/transactions`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ tx: tx.toXDR() }) });
  if (!s.ok) throw new Error(`trustline failed: ${await s.text()}`);
  mkdirSync(new URL("./state/", import.meta.url), { recursive: true });
  writeFileSync(FILE, JSON.stringify({ public: kp.publicKey(), secret: kp.secret() }), { mode: 0o600 });
  return kp.publicKey();
}
if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/")}`) console.log(await ensurePayee());
