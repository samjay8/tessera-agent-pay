import { createHash } from "node:crypto";
import { Address, Keypair, hash, xdr } from "@stellar/stellar-sdk";
import type { ClientStellarSigner } from "@x402/stellar";
import { CoordinatorClient, type CoordinatorOptions } from "./coordinator.js";
import { InvalidSignedEntryError, TesseraError } from "./errors.js";

export interface TesseraSignerOptions {
  /** The Tessera group account (G…). Must match the coordinator's `/v1/group`. */
  address: string;
  /** The coordinator that runs signing sessions for this route. */
  coordinator: CoordinatorOptions | CoordinatorClient;
  /** Called with every signed entry, e.g. to record the session for history. */
  onSigned?: (info: { hash: string; session: string; signers: string[] }) => void;
}

type AuthorizeEntryFn = NonNullable<ClientStellarSigner["authorizeEntry"]>;

/**
 * An x402 `ClientStellarSigner` whose key is a Tessera FROST group.
 *
 * The x402 exact scheme builds a SEP-41 `transfer(from, to, amount)` call and
 * asks the signer to authorize it. Instead of signing locally, this sends the
 * Soroban authorization entry to a tessera-coordinator's `/v1/authorize`; each
 * signer decodes the invocation tree, applies its own policy and contributes a
 * share only if the policy holds. The returned entry is checked here before it
 * is used: same invocation, address, nonce and expiry, and one signature that
 * verifies under the group key.
 */
export function createTesseraSigner(opts: TesseraSignerOptions): ClientStellarSigner {
  const client =
    opts.coordinator instanceof CoordinatorClient
      ? opts.coordinator
      : new CoordinatorClient(opts.coordinator);

  const authorizeEntry: AuthorizeEntryFn = async (
    entry,
    _signer,
    validUntilLedgerSeq,
    networkPassphrase,
  ) => {
    const prepared = withExpiration(entry, opts.address, validUntilLedgerSeq);
    const preparedXdr = prepared.toXdr("base64");
    const res = await client.authorize(preparedXdr, idempotencyKey(preparedXdr));
    const signed = xdr.SorobanAuthorizationEntry.fromXdr(res.auth_entry, "base64");
    verifySignedEntry(prepared, signed, opts.address, networkPassphrase);
    opts.onSigned?.({ hash: res.hash, session: res.session, signers: res.signers });
    return signed;
  };

  return {
    address: opts.address,
    // The exact scheme only calls this through the SDK's default authorizer,
    // which `authorizeEntry` replaces: a group never signs raw payloads.
    signAuthEntry: async () => {
      throw new TesseraError("Tessera signs whole authorization entries, not raw payloads");
    },
    authorizeEntry,
  };
}

/** A copy of `entry` with its address credentials' expiry set; checks the address. */
export function withExpiration(
  entry: xdr.SorobanAuthorizationEntry,
  groupAddress: string,
  validUntilLedgerSeq: number,
): xdr.SorobanAuthorizationEntry {
  const creds = addressCredentials(entry);
  const who = Address.fromScAddress(creds.address).toString();
  if (who !== groupAddress) {
    throw new TesseraError(`auth entry is for ${who}, not the group ${groupAddress}`);
  }
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: creds.address,
        nonce: creds.nonce,
        signatureExpirationLedger: validUntilLedgerSeq,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: entry.rootInvocation,
  });
}

/**
 * Checks the coordinator changed nothing but the signature, and that the
 * signature is a valid Ed25519 signature by the group key over the entry's
 * authorization preimage. The coordinator verifies this too; checking again
 * here means a compromised or buggy coordinator can't hand back something else.
 */
export function verifySignedEntry(
  sent: xdr.SorobanAuthorizationEntry,
  got: xdr.SorobanAuthorizationEntry,
  groupAddress: string,
  networkPassphrase: string,
): void {
  const a = addressCredentials(sent);
  const b = addressCredentials(got);

  if (sent.rootInvocation.toXdr("base64") !== got.rootInvocation.toXdr("base64")) {
    throw new InvalidSignedEntryError("coordinator changed the invocation");
  }
  if (a.address.toXdr("base64") !== b.address.toXdr("base64") || a.nonce !== b.nonce) {
    throw new InvalidSignedEntryError("coordinator changed the address or nonce");
  }
  if (a.signatureExpirationLedger !== b.signatureExpirationLedger) {
    throw new InvalidSignedEntryError("coordinator changed the expiry");
  }

  const preimage = xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
    new xdr.HashIdPreimageSorobanAuthorization({
      networkId: hash(Buffer.from(networkPassphrase)),
      nonce: b.nonce,
      signatureExpirationLedger: b.signatureExpirationLedger,
      invocation: got.rootInvocation,
    }),
  );
  const payload = hash(Buffer.from(preimage.toXdr()));

  const { publicKey, signature } = readSignature(b.signature);
  const group = Keypair.fromPublicKey(groupAddress);
  if (!Buffer.from(group.rawPublicKey()).equals(Buffer.from(publicKey))) {
    throw new InvalidSignedEntryError("entry is signed by a key other than the group's");
  }
  if (!group.verify(payload, Buffer.from(signature))) {
    throw new InvalidSignedEntryError("signature does not verify under the group key");
  }
}

/** `[{public_key: bytes, signature: bytes}]`, the account signature format Soroban expects. */
function readSignature(sig: xdr.ScVal): { publicKey: Uint8Array; signature: Uint8Array } {
  const wire = sig.toXdrObject() as {
    type: number;
    vec?: { type: number; map?: { key: { sym?: unknown }; val: { bytes?: Uint8Array } }[] }[];
  };
  const vec = wire.vec ?? [];
  if (vec.length !== 1 || !vec[0]?.map) {
    throw new InvalidSignedEntryError(`expected one account signature, got ${vec.length}`);
  }
  // Symbols decode as XdrString objects, not plain strings.
  const fields = new Map(vec[0].map.map((e) => [String(e.key.sym), e.val.bytes]));
  const publicKey = fields.get("public_key");
  const signature = fields.get("signature");
  if (!publicKey || !signature) {
    throw new InvalidSignedEntryError("signature is missing public_key or signature");
  }
  return { publicKey, signature };
}

function addressCredentials(entry: xdr.SorobanAuthorizationEntry): xdr.SorobanAddressCredentials {
  const creds = entry.credentials;
  // Tessera signers sign legacy address credentials only (see tessera-wasm's
  // `check`, which refuses source-account credentials the same way). Current
  // Stellar RPC simulation returns CAP-71 `AddressV2` entries, which carry the
  // same fields; `withExpiration` re-issues them as legacy credentials, which
  // the network still accepts. The signed payload is then the legacy preimage,
  // not the address-bound one: nonce uniqueness per address still prevents replay.
  if (creds.type === "sorobanCredentialsAddress") return creds.address;
  if (creds.type === "sorobanCredentialsAddressV2") return creds.addressV2;
  throw new TesseraError(`unsupported credentials type ${creds.type}`);
}

/** Same entry (after the expiry is set) → same key, so a retried request never spends twice. */
function idempotencyKey(entryXdr: string): string {
  return `x402-${createHash("sha256").update(entryXdr).digest("hex").slice(0, 32)}`;
}
