import {
  CoordinatorError,
  PolicyRefusedError,
  SignersUnavailableError,
} from "./errors.js";

export interface CoordinatorOptions {
  /** Base URL of a tessera-coordinator, e.g. `http://localhost:7400`. */
  url: string;
  /** Bearer token for `/v1/*`, when the coordinator is configured with one. */
  token?: string;
  /** Injected for tests; defaults to `globalThis.fetch`. */
  fetch?: typeof globalThis.fetch;
  /** Abort a signing session that takes longer than this. Default 30 s. */
  timeoutMs?: number;
}

/** `POST /v1/authorize` 200 body (tessera-coordinator `api/openapi.yaml`). */
export interface AuthorizeResponse {
  session: string;
  /** Authorization payload hash, hex. */
  hash: string;
  /** Signed SorobanAuthorizationEntry, base64 XDR. */
  auth_entry: string;
  /** FROST identifiers of the signers that took part. */
  signers: string[];
  latest_ledger: number;
}

/** `GET /v1/group` body. */
export interface GroupInfo {
  /** The group's G… account. */
  account: string;
  threshold: number;
  /** Network passphrase. */
  network: string;
  signers: { url?: string; identifier?: string; policy_sha256?: string }[];
}

/** Minimal client for the tessera-coordinator HTTP API (`api/openapi.yaml`). */
export class CoordinatorClient {
  private readonly fetch: typeof globalThis.fetch;
  private readonly base: string;

  constructor(private readonly opts: CoordinatorOptions) {
    this.fetch = opts.fetch ?? globalThis.fetch.bind(globalThis);
    this.base = opts.url.replace(/\/+$/, "");
  }

  /**
   * `POST /v1/authorize`: have the group sign a Soroban authorization entry.
   * `latestLedger` is only needed when the coordinator has no RPC configured;
   * with one, the coordinator reads the ledger itself and ignores it.
   */
  async authorize(
    authEntryXdr: string,
    idempotencyKey: string,
    latestLedger?: number,
  ): Promise<AuthorizeResponse> {
    const body: Record<string, unknown> = { auth_entry: authEntryXdr };
    if (latestLedger !== undefined) body.latest_ledger = latestLedger;
    return this.post<AuthorizeResponse>("/v1/authorize", body, idempotencyKey);
  }

  /** `GET /v1/group`: the group account, threshold, network and signer policy hashes. */
  async group(): Promise<GroupInfo> {
    const res = await this.request("/v1/group", { method: "GET" });
    return (await res.json()) as GroupInfo;
  }

  private async post<T>(path: string, body: unknown, idempotencyKey: string): Promise<T> {
    const res = await this.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": idempotencyKey },
      body: JSON.stringify(body),
    });
    return (await res.json()) as T;
  }

  private async request(path: string, init: RequestInit): Promise<Response> {
    const headers = new Headers(init.headers);
    if (this.opts.token) headers.set("authorization", `Bearer ${this.opts.token}`);
    const signal = AbortSignal.timeout(this.opts.timeoutMs ?? 30_000);
    const res = await this.fetch(`${this.base}${path}`, { ...init, headers, signal });
    if (res.ok) return res;

    const text = await res.text();
    let parsed: { error?: string; refusals?: Record<string, string[]> } = {};
    try {
      parsed = JSON.parse(text);
    } catch {
      // not JSON: keep the raw text below
    }
    const message = parsed.error ?? (text || res.statusText);
    if (res.status === 403) throw new PolicyRefusedError(parsed.refusals ?? {}, message);
    if (res.status === 503) throw new SignersUnavailableError(message);
    throw new CoordinatorError(res.status, message);
  }
}
