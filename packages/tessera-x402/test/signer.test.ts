import {
  Address,
  Keypair,
  Networks,
  authorizeEntry,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk";
import { isClientStellarSigner } from "@x402/stellar";
import { describe, expect, it, vi } from "vitest";
import {
  CoordinatorError,
  InvalidSignedEntryError,
  PolicyRefusedError,
  SignersUnavailableError,
  TesseraError,
  createTesseraSigner,
  withExpiration,
} from "../src/index.js";

// Stands in for the FROST group: the aggregate signature is an ordinary Ed25519
// signature by the group key, so a single keypair produces exactly what the
// coordinator returns.
const group = Keypair.random();
const payee = Keypair.random().publicKey();
const USDC_TESTNET = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const PASSPHRASE = Networks.TESTNET;

function transferEntry(from = group.publicKey(), amount = 100_000n): xdr.SorobanAuthorizationEntry {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(from).toScAddress(),
        nonce: 7_331n,
        signatureExpirationLedger: 0,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: invocation(from, amount),
  });
}

function invocation(from: string, amount: bigint): xdr.SorobanAuthorizedInvocation {
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(USDC_TESTNET).toScAddress(),
        functionName: "transfer",
        args: [
          nativeToScVal(from, { type: "address" }),
          nativeToScVal(payee, { type: "address" }),
          nativeToScVal(amount, { type: "i128" }),
        ],
      }),
    ),
    subInvocations: [],
  });
}

type Handler = (body: { auth_entry: string }) => Promise<Response> | Response;

/** A fake coordinator: records requests and answers with `handler`. */
function fakeCoordinator(handler: Handler) {
  const calls: { url: string; headers: Headers; body: { auth_entry: string } }[] = [];
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { auth_entry: string };
    calls.push({ url: String(url), headers: new Headers(init?.headers), body });
    return handler(body);
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls };
}

/** Signs whatever it is sent with `key`, like a coordinator whose signers all approve. */
function approving(key = group, mutate?: (e: xdr.SorobanAuthorizationEntry) => xdr.SorobanAuthorizationEntry): Handler {
  return async ({ auth_entry }) => {
    let entry = xdr.SorobanAuthorizationEntry.fromXdr(auth_entry, "base64");
    if (mutate) entry = mutate(entry);
    const exp =
      entry.credentials.type === "sorobanCredentialsAddress"
        ? entry.credentials.address.signatureExpirationLedger
        : 0;
    const signed = await authorizeEntry(entry, key, exp, PASSPHRASE);
    return Response.json({
      session: "s-1",
      hash: "ab".repeat(32),
      auth_entry: signed.toXdr("base64"),
      signers: ["01000000", "02000000"],
      latest_ledger: 5_000,
    });
  };
}

function signerWith(handler: Handler, onSigned?: () => void) {
  const coord = fakeCoordinator(handler);
  const signer = createTesseraSigner({
    address: group.publicKey(),
    coordinator: { url: "http://coordinator.test/", token: "test-token", fetch: coord.fetch },
    onSigned,
  });
  return { signer, calls: coord.calls };
}

describe("createTesseraSigner", () => {
  it("is a ClientStellarSigner with an authorizeEntry override", () => {
    const { signer } = signerWith(approving());
    expect(isClientStellarSigner(signer)).toBe(true);
    expect(signer.address).toBe(group.publicKey());
    expect(signer.authorizeEntry).toBeTypeOf("function");
  });

  it("has the group sign the entry through /v1/authorize and checks the result", async () => {
    const onSigned = vi.fn();
    const { signer, calls } = signerWith(approving(), onSigned);

    const signed = await signer.authorizeEntry!(transferEntry(), group, 5_012, PASSPHRASE);

    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.url).toBe("http://coordinator.test/v1/authorize");
    expect(call.headers.get("authorization")).toBe("Bearer test-token");
    expect(call.headers.get("idempotency-key")).toMatch(/^x402-[0-9a-f]{32}$/);
    // The expiry x402 asked for is set before the signers see the entry.
    const sent = xdr.SorobanAuthorizationEntry.fromXdr(call.body.auth_entry, "base64");
    expect(sent.credentials.type === "sorobanCredentialsAddress" && sent.credentials.address.signatureExpirationLedger).toBe(5_012);
    expect(signed.credentials.type).toBe("sorobanCredentialsAddress");
    expect(onSigned).toHaveBeenCalledWith({ hash: "ab".repeat(32), session: "s-1", signers: ["01000000", "02000000"] });
  });

  it("sends the same idempotency key when the same payment is retried", async () => {
    const { signer, calls } = signerWith(approving());
    await signer.authorizeEntry!(transferEntry(), group, 5_012, PASSPHRASE);
    await signer.authorizeEntry!(transferEntry(), group, 5_012, PASSPHRASE);
    await signer.authorizeEntry!(transferEntry(), group, 5_013, PASSPHRASE);
    const keys = calls.map((c) => c.headers.get("idempotency-key"));
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it("reports every signer's reasons when the policy refuses", async () => {
    const { signer } = signerWith(() =>
      Response.json(
        {
          error: "policy refused the request",
          refusals: { "01000000": ["spends 100 USDC, more than per_transaction 2"] },
        },
        { status: 403 },
      ),
    );
    const err = await signer.authorizeEntry!(transferEntry(), group, 5_012, PASSPHRASE).catch((e) => e);
    expect(err).toBeInstanceOf(PolicyRefusedError);
    expect((err as PolicyRefusedError).refusals["01000000"]).toEqual([
      "spends 100 USDC, more than per_transaction 2",
    ]);
    expect(String(err.message)).toContain("signer 01000000: spends 100 USDC");
  });

  it("maps 503 and other failures", async () => {
    const down = signerWith(() => Response.json({ error: "only 1 of 2 signers" }, { status: 503 }));
    await expect(down.signer.authorizeEntry!(transferEntry(), group, 1, PASSPHRASE)).rejects.toBeInstanceOf(SignersUnavailableError);

    const broken = signerWith(() => new Response("bad gateway", { status: 502 }));
    await expect(broken.signer.authorizeEntry!(transferEntry(), group, 1, PASSPHRASE)).rejects.toBeInstanceOf(CoordinatorError);
  });

  it("refuses an entry whose invocation the coordinator changed", async () => {
    const { signer } = signerWith(
      approving(group, (e) => new xdr.SorobanAuthorizationEntry({ credentials: e.credentials, rootInvocation: invocation(group.publicKey(), 999_999_999n) })),
    );
    await expect(signer.authorizeEntry!(transferEntry(), group, 5_012, PASSPHRASE)).rejects.toThrow(/changed the invocation/);
  });

  it("refuses an entry signed by any key but the group's", async () => {
    const { signer } = signerWith(approving(Keypair.random()));
    await expect(signer.authorizeEntry!(transferEntry(), group, 5_012, PASSPHRASE)).rejects.toBeInstanceOf(InvalidSignedEntryError);
  });

  it("refuses a signature made for another network", async () => {
    const { signer } = signerWith(async ({ auth_entry }) => {
      const entry = xdr.SorobanAuthorizationEntry.fromXdr(auth_entry, "base64");
      const signed = await authorizeEntry(entry, group, 5_012, Networks.PUBLIC);
      return Response.json({ session: "s", hash: "00".repeat(32), auth_entry: signed.toXdr("base64"), signers: [], latest_ledger: 1 });
    });
    await expect(signer.authorizeEntry!(transferEntry(), group, 5_012, PASSPHRASE)).rejects.toThrow(/does not verify/);
  });

  it("never signs raw payloads", async () => {
    const { signer } = signerWith(approving());
    await expect(signer.signAuthEntry("AAAA")).rejects.toBeInstanceOf(TesseraError);
  });
});

describe("withExpiration", () => {
  it("refuses an entry for another account", () => {
    const other = Keypair.random().publicKey();
    expect(() => withExpiration(transferEntry(other), group.publicKey(), 10)).toThrow(/not the group/);
  });

  it("re-issues a CAP-71 AddressV2 entry (what current RPC simulation returns) as legacy address credentials", () => {
    const legacy = transferEntry();
    const v2 = new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(
        (legacy.credentials as { address: xdr.SorobanAddressCredentials }).address,
      ),
      rootInvocation: legacy.rootInvocation,
    });
    const out = withExpiration(v2, group.publicKey(), 10);
    expect(out.credentials.type).toBe("sorobanCredentialsAddress");
    expect(out.toXdr("base64")).toBe(withExpiration(legacy, group.publicKey(), 10).toXdr("base64"));
  });

  it("leaves the original entry untouched", () => {
    const entry = transferEntry();
    const before = entry.toXdr("base64");
    withExpiration(entry, group.publicKey(), 10);
    expect(entry.toXdr("base64")).toBe(before);
  });
});
