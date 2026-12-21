/** Base class for every error this package throws. */
export class TesseraError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/**
 * The signers refused the authorization on their own policy (coordinator 403).
 * `refusals` maps each refusing signer's identifier to its reasons.
 */
export class PolicyRefusedError extends TesseraError {
  constructor(
    readonly refusals: Record<string, string[]>,
    message = "policy refused the request",
  ) {
    super(`${message}: ${formatRefusals(refusals)}`);
  }
}

/** Fewer than `threshold` signers answered (coordinator 503). */
export class SignersUnavailableError extends TesseraError {}

/** The coordinator, a signer or the RPC failed, or the request was malformed. */
export class CoordinatorError extends TesseraError {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(`coordinator answered ${status}: ${message}`);
  }
}

/** The coordinator returned an entry we will not use (changed, or badly signed). */
export class InvalidSignedEntryError extends TesseraError {}

export function formatRefusals(refusals: Record<string, string[]>): string {
  const parts = Object.entries(refusals).map(
    ([signer, reasons]) => `signer ${signer}: ${reasons.join("; ")}`,
  );
  return parts.length > 0 ? parts.join(" | ") : "no reasons given";
}
