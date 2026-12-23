//! A human-approval gate in front of one Tessera signer.
//!
//! The coordinator talks to the gate as if it were the signer (`tessera/signer/v1`).
//! Everything is passed through untouched except the request for a signature
//! share over an authorization entry (`POST /v1/round2/auth`), which is
//! forwarded only if the owner has approved a payment that covers it:
//!
//! 1. the entry is decoded and must be one token transfer to one payee;
//! 2. an unused approval for that token, payee and network, for at least that
//!    amount, and not older than the approval window, must exist;
//! 3. the approval is marked in use, the request is forwarded, and the approval
//!    is spent if the signer answered with a share.
//!
//! Plain transaction signing (`POST /v1/round2`) is refused: x402 payments use
//! authorization entries, and nothing else should be released by a human gate
//! that cannot show the owner what it is.
//!
//! The agent's side is a small admin API (`/gate/requests`) behind its own
//! bearer token. It can ask for approval; it cannot give it.

pub mod approvals;
pub mod entry;
pub mod telegram;

use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, Path, Request as HttpRequest, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;
use tessera_core::protocol::AuthRound2Request;
use tokio::sync::mpsc;

use approvals::{Request, Status, Store};

/// Everything the gate needs.
pub struct Gate {
    /// The signer behind the gate, e.g. `http://127.0.0.1:7403`.
    pub upstream: String,
    /// Network name the signer is configured for (`testnet`).
    pub network: String,
    /// Bearer token for `/gate/*`.
    pub admin_token: String,
    /// Approvals.
    pub store: Arc<Store>,
    /// New requests go here; the Telegram task (or a test) reads them.
    pub outbox: mpsc::UnboundedSender<Request>,
    /// HTTP client for the upstream signer.
    pub client: reqwest::Client,
}

type Shared = Arc<Gate>;

/// The gate's HTTP routes.
pub fn router(gate: Gate) -> Router {
    let gate = Arc::new(gate);
    Router::new()
        .route("/gate/requests", post(create))
        .route("/gate/requests/{id}", get(status))
        .route("/healthz", get(|| async { Json(json!({ "status": "ok", "gate": true })) }))
        .route("/v1/round2", post(refuse_transaction))
        .route("/v1/round2/auth", post(round2_auth))
        .fallback(pass_through)
        .layer(DefaultBodyLimit::max(256 * 1024))
        .with_state(gate)
}

fn err(status: StatusCode, msg: impl ToString) -> Response {
    (status, Json(json!({ "error": msg.to_string() }))).into_response()
}

fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn admin(g: &Gate, h: &HeaderMap) -> Result<(), Response> {
    let given = h.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("Bearer "));
    if given.is_some_and(|t| ct_eq(t.as_bytes(), g.admin_token.as_bytes())) {
        Ok(())
    } else {
        Err(err(StatusCode::UNAUTHORIZED, "missing or wrong gate token"))
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NewRequest {
    token: String,
    payee: String,
    /// Smallest units, as a string so it survives JSON.
    amount: String,
    #[serde(default = "seven")]
    decimals: u32,
    #[serde(default)]
    symbol: String,
    #[serde(default)]
    network: Option<String>,
    #[serde(default)]
    note: String,
}

fn seven() -> u32 {
    7
}

fn stellar_address(s: &str) -> bool {
    s.len() == 56 && matches!(s.as_bytes().first(), Some(b'G' | b'C')) && s.bytes().all(|b| matches!(b, b'A'..=b'Z' | b'2'..=b'7'))
}

async fn create(State(g): State<Shared>, headers: HeaderMap, body: Bytes) -> Response {
    if let Err(r) = admin(&g, &headers) {
        return r;
    }
    let req: NewRequest = match serde_json::from_slice(&body) {
        Ok(r) => r,
        Err(e) => return err(StatusCode::BAD_REQUEST, format!("bad request body: {e}")),
    };
    let Ok(amount) = req.amount.parse::<i128>() else {
        return err(StatusCode::BAD_REQUEST, "amount must be an integer string in the token's smallest unit");
    };
    if amount <= 0 {
        return err(StatusCode::BAD_REQUEST, "amount must be positive");
    }
    if !req.token.starts_with('C') || !stellar_address(&req.token) || !stellar_address(&req.payee) {
        return err(StatusCode::BAD_REQUEST, "token must be a contract address and payee a Stellar address");
    }
    if req.decimals > 18 {
        return err(StatusCode::BAD_REQUEST, "decimals must be at most 18");
    }
    let symbol: String = req.symbol.chars().filter(char::is_ascii_alphanumeric).take(12).collect();
    if let Some(n) = &req.network
        && *n != g.network
    {
        return err(StatusCode::BAD_REQUEST, format!("this gate is for {}, not {n}", g.network));
    }
    let draft = approvals::draft(&req.token, &req.payee, amount, req.decimals, &symbol, &g.network, &req.note);
    match g.store.create(draft) {
        Ok(r) => {
            let id = r.id.clone();
            if g.outbox.send(r).is_err() {
                let _ = g.store.decide(&id, false);
                return err(StatusCode::SERVICE_UNAVAILABLE, "no way to reach the owner");
            }
            (StatusCode::CREATED, Json(json!({ "id": id, "status": Status::Pending }))).into_response()
        }
        Err(e @ approvals::Error::TooMany) => err(StatusCode::TOO_MANY_REQUESTS, e),
        Err(e) => err(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn status(State(g): State<Shared>, headers: HeaderMap, Path(id): Path<String>) -> Response {
    if let Err(r) = admin(&g, &headers) {
        return r;
    }
    match g.store.get(&id) {
        Some((_, s)) => Json(json!({ "id": id, "status": s })).into_response(),
        None => err(StatusCode::NOT_FOUND, "unknown request"),
    }
}

async fn refuse_transaction() -> Response {
    err(
        StatusCode::FORBIDDEN,
        "the approval gate signs payment authorizations only, not whole transactions",
    )
}

async fn round2_auth(State(g): State<Shared>, headers: HeaderMap, body: Bytes) -> Response {
    let req: AuthRound2Request = match serde_json::from_slice(&body) {
        Ok(r) => r,
        Err(e) => return err(StatusCode::BAD_REQUEST, format!("bad request body: {e}")),
    };
    let pay = match entry::payment(&req.auth_entry) {
        Ok(p) => p,
        Err(e) => return gate_refusal(format!("not a payment the gate can approve: {e}")),
    };
    let Some(id) = g.store.claim(&pay.token, &pay.payee, &g.network, pay.amount) else {
        return gate_refusal(format!(
            "no owner approval for {} of {} to {} on {}",
            pay.amount, pay.token, pay.payee, g.network
        ));
    };
    let resp = forward(&g, Method::POST, "/v1/round2/auth", &headers, body).await;
    if resp.status().is_success() {
        g.store.finish(&id);
    } else {
        g.store.release(&id);
    }
    resp
}

/// The same shape as the signer's own refusal, so the coordinator reports it like one.
fn gate_refusal(reason: String) -> Response {
    (
        StatusCode::FORBIDDEN,
        Json(json!({ "error": "policy refused the authorization", "violations": [format!("human approval: {reason}")] })),
    )
        .into_response()
}

async fn pass_through(State(g): State<Shared>, req: HttpRequest) -> Response {
    let (parts, body) = req.into_parts();
    let Ok(bytes) = axum::body::to_bytes(body, 256 * 1024).await else {
        return err(StatusCode::PAYLOAD_TOO_LARGE, "body too large");
    };
    let pq = parts.uri.path_and_query().map(|p| p.as_str()).unwrap_or("/");
    forward(&g, parts.method, pq, &parts.headers, bytes).await
}

async fn forward(g: &Gate, method: Method, path_and_query: &str, headers: &HeaderMap, body: Bytes) -> Response {
    let url = format!("{}{path_and_query}", g.upstream.trim_end_matches('/'));
    let mut rb = g.client.request(method, url).body(body);
    for name in [header::AUTHORIZATION, header::CONTENT_TYPE] {
        if let Some(v) = headers.get(&name) {
            rb = rb.header(name, v);
        }
    }
    match rb.send().await {
        Ok(up) => {
            let status = StatusCode::from_u16(up.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
            let ct = up.headers().get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).map(str::to_owned);
            let bytes = up.bytes().await.unwrap_or_default();
            let mut resp = (status, bytes).into_response();
            if let Some(ct) = ct.and_then(|c| HeaderValue::from_str(&c).ok()) {
                resp.headers_mut().insert(header::CONTENT_TYPE, ct);
            }
            resp
        }
        Err(e) => err(StatusCode::BAD_GATEWAY, format!("signer unreachable: {}", e.without_url())),
    }
}
