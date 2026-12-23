//! The gate end to end: a fake signer behind it, a fake Telegram beside it.

#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, missing_docs)]

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicU64, AtomicU16, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::post;
use axum::{Json, Router};
use serde_json::{Value, json};
use tessera_core::stellar;
use tessera_core::xdr::*;
use tessera_gate::approvals::{Limits, Store, system_clock};
use tessera_gate::telegram::{Telegram, deliver};
use tessera_gate::{Gate, router};
use tokio::sync::mpsc;

const USDC: &str = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const OTHER_TOKEN: &str = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const ADMIN: &str = "gate-admin-token";

async fn serve(app: Router) -> String {
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = l.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(l, app).await.unwrap() });
    format!("http://{addr}")
}

fn payee(n: u8) -> String {
    stellar::account_id(&[n; 32])
}

fn entry_with(token: &str, to: &str, units: u64, calls: usize) -> String {
    let account = |k: [u8; 32]| ScVal::Address(ScAddress::Account(AccountId(PublicKey::PublicKeyTypeEd25519(Uint256(k)))));
    let to_val = ScVal::Address(match to.parse::<ScAddress>() {
        Ok(a) => a,
        Err(_) => panic!("bad address {to}"),
    });
    let invoke = |fun: &str| InvokeContractArgs {
        contract_address: ScAddress::Contract(token.parse().unwrap()),
        function_name: ScSymbol(fun.as_bytes().to_vec().try_into().unwrap()),
        args: vec![account([1; 32]), to_val.clone(), ScVal::I128(Int128Parts { hi: 0, lo: units })].try_into().unwrap(),
    };
    let sub: Vec<SorobanAuthorizedInvocation> = (1..calls)
        .map(|_| SorobanAuthorizedInvocation {
            function: SorobanAuthorizedFunction::ContractFn(invoke("transfer")),
            sub_invocations: VecM::default(),
        })
        .collect();
    let e = SorobanAuthorizationEntry {
        credentials: SorobanCredentials::Address(SorobanAddressCredentials {
            address: ScAddress::Account(AccountId(PublicKey::PublicKeyTypeEd25519(Uint256([1; 32])))),
            nonce: 9,
            signature_expiration_ledger: 100,
            signature: ScVal::Void,
        }),
        root_invocation: SorobanAuthorizedInvocation {
            function: SorobanAuthorizedFunction::ContractFn(invoke("transfer")),
            sub_invocations: sub.try_into().unwrap(),
        },
    };
    tessera_core::auth::encode_entry(&e).unwrap()
}

fn entry(token: &str, to: &str, units: u64) -> String {
    entry_with(token, to, units, 1)
}

// ---- fake signer -----------------------------------------------------------

#[derive(Default)]
struct Upstream {
    calls: Mutex<Vec<(String, Option<String>)>>,
    round2_status: AtomicU16,
}

async fn fake_signer() -> (String, Arc<Upstream>) {
    let up = Arc::new(Upstream::default());
    up.round2_status.store(200, Ordering::SeqCst);
    async fn any(State(u): State<Arc<Upstream>>, uri: axum::http::Uri, h: HeaderMap) -> (StatusCode, Json<Value>) {
        let auth = h.get("authorization").and_then(|v| v.to_str().ok()).map(str::to_owned);
        u.calls.lock().unwrap().push((uri.path().to_owned(), auth));
        if uri.path() == "/v1/round2/auth" {
            let s = u.round2_status.load(Ordering::SeqCst);
            return if s == 200 {
                (StatusCode::OK, Json(json!({ "identifier": "03", "share": "abcd" })))
            } else {
                (StatusCode::FORBIDDEN, Json(json!({ "error": "policy refused the authorization", "violations": ["s3 says no"] })))
            };
        }
        (StatusCode::OK, Json(json!({ "ok": true })))
    }
    let app = Router::new().fallback(any).with_state(up.clone());
    (serve(app).await, up)
}

// ---- gate under test -------------------------------------------------------

struct Rig {
    gate: String,
    upstream: Arc<Upstream>,
    store: Arc<Store>,
    now: Arc<AtomicU64>,
    _outbox: mpsc::UnboundedReceiver<tessera_gate::approvals::Request>,
    http: reqwest::Client,
}

async fn rig() -> Rig {
    let (up_url, upstream) = fake_signer().await;
    let now = Arc::new(AtomicU64::new(1_000_000));
    let n = now.clone();
    let store = Arc::new(Store::new(Limits::default(), Arc::new(move || n.load(Ordering::SeqCst))));
    let (tx, outbox) = mpsc::unbounded_channel();
    let gate = Gate {
        upstream: up_url,
        network: "testnet".into(),
        admin_token: ADMIN.into(),
        store: store.clone(),
        outbox: tx,
        client: reqwest::Client::new(),
    };
    Rig { gate: serve(router(gate)).await, upstream, store, now, _outbox: outbox, http: reqwest::Client::new() }
}

impl Rig {
    async fn ask(&self, token: &str, to: &str, units: &str) -> (StatusCode, Value) {
        let r = self
            .http
            .post(format!("{}/gate/requests", self.gate))
            .bearer_auth(ADMIN)
            .json(&json!({ "token": token, "payee": to, "amount": units, "symbol": "USDC", "note": "buy the dataset" }))
            .send()
            .await
            .unwrap();
        (StatusCode::from_u16(r.status().as_u16()).unwrap(), r.json().await.unwrap())
    }

    /// Creates a request and answers it as the owner would.
    async fn approved(&self, token: &str, to: &str, units: &str) -> String {
        let (s, v) = self.ask(token, to, units).await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        let id = v["id"].as_str().unwrap().to_owned();
        self.store.decide(&id, true).unwrap();
        id
    }

    async fn sign(&self, auth_entry: &str) -> (StatusCode, Value) {
        let body = json!({ "session": "s1", "auth_entry": auth_entry, "latest_ledger": 10, "commitments": BTreeMap::<String, String>::new() });
        let r = self
            .http
            .post(format!("{}/v1/round2/auth", self.gate))
            .header("authorization", "Bearer coordinator-token")
            .json(&body)
            .send()
            .await
            .unwrap();
        (StatusCode::from_u16(r.status().as_u16()).unwrap(), r.json().await.unwrap())
    }

    fn round2_calls(&self) -> usize {
        self.upstream.calls.lock().unwrap().iter().filter(|(p, _)| p == "/v1/round2/auth").count()
    }

    async fn status(&self, id: &str) -> String {
        let v: Value = self
            .http
            .get(format!("{}/gate/requests/{id}", self.gate))
            .bearer_auth(ADMIN)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        v["status"].as_str().unwrap().to_owned()
    }
}

// ---- tests -----------------------------------------------------------------

#[tokio::test]
async fn everything_but_a_signature_share_passes_through() {
    let r = rig().await;
    let resp = r
        .http
        .post(format!("{}/v1/round1", r.gate))
        .header("authorization", "Bearer coordinator-token")
        .json(&json!({ "session": "s1" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), 200);
    let calls = r.upstream.calls.lock().unwrap().clone();
    assert_eq!(calls, vec![("/v1/round1".to_string(), Some("Bearer coordinator-token".to_string()))]);
}

#[tokio::test]
async fn no_approval_means_no_share_and_the_signer_is_never_asked() {
    let r = rig().await;
    let (s, v) = r.sign(&entry(USDC, &payee(7), 50_000_000)).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    assert!(v["violations"][0].as_str().unwrap().contains("no owner approval"), "{v}");
    assert_eq!(r.round2_calls(), 0);
}

#[tokio::test]
async fn an_approval_releases_exactly_one_share() {
    let r = rig().await;
    let id = r.approved(USDC, &payee(7), "50000000").await;
    let (s, v) = r.sign(&entry(USDC, &payee(7), 50_000_000)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["share"], "abcd");
    assert_eq!(r.status(&id).await, "used");
    // The same approval cannot be spent twice.
    let (s, _) = r.sign(&entry(USDC, &payee(7), 50_000_000)).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    assert_eq!(r.round2_calls(), 1);
}

#[tokio::test]
async fn a_smaller_payment_is_covered_a_larger_one_is_not() {
    let r = rig().await;
    r.approved(USDC, &payee(7), "50000000").await;
    let (s, _) = r.sign(&entry(USDC, &payee(7), 50_000_001)).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, _) = r.sign(&entry(USDC, &payee(7), 40_000_000)).await;
    assert_eq!(s, StatusCode::OK);
}

#[tokio::test]
async fn the_payee_and_the_token_must_match() {
    let r = rig().await;
    r.approved(USDC, &payee(7), "50000000").await;
    let (s, _) = r.sign(&entry(USDC, &payee(8), 10)).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "other payee");
    let (s, _) = r.sign(&entry(OTHER_TOKEN, &payee(7), 10)).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "other token");
    assert_eq!(r.round2_calls(), 0);
}

#[tokio::test]
async fn splitting_a_payment_over_calls_still_counts_the_total() {
    let r = rig().await;
    r.approved(USDC, &payee(7), "50000000").await;
    // Three transfers of 2 USDC total 6, over the 5 approved; two total 4.
    let (s, _) = r.sign(&entry_with(USDC, &payee(7), 20_000_000, 3)).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, _) = r.sign(&entry_with(USDC, &payee(7), 20_000_000, 2)).await;
    assert_eq!(s, StatusCode::OK);
}

#[tokio::test]
async fn a_denied_or_pending_request_releases_nothing() {
    let r = rig().await;
    let (_, v) = r.ask(USDC, &payee(7), "50000000").await;
    let id = v["id"].as_str().unwrap().to_owned();
    let (s, _) = r.sign(&entry(USDC, &payee(7), 10)).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "pending");
    r.store.decide(&id, false).unwrap();
    assert_eq!(r.status(&id).await, "denied");
    let (s, _) = r.sign(&entry(USDC, &payee(7), 10)).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "denied");
    assert_eq!(r.round2_calls(), 0);
}

#[tokio::test]
async fn an_approval_expires() {
    let r = rig().await;
    let id = r.approved(USDC, &payee(7), "50000000").await;
    r.now.fetch_add(601, Ordering::SeqCst);
    assert_eq!(r.status(&id).await, "expired");
    let (s, _) = r.sign(&entry(USDC, &payee(7), 10)).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn an_unanswered_request_expires_and_cannot_be_approved_late() {
    let r = rig().await;
    let (_, v) = r.ask(USDC, &payee(7), "50000000").await;
    let id = v["id"].as_str().unwrap().to_owned();
    r.now.fetch_add(301, Ordering::SeqCst);
    assert_eq!(r.status(&id).await, "expired");
    assert!(r.store.decide(&id, true).is_err());
}

#[tokio::test]
async fn if_the_signer_refuses_the_approval_is_not_spent() {
    let r = rig().await;
    let id = r.approved(USDC, &payee(7), "50000000").await;
    r.upstream.round2_status.store(403, Ordering::SeqCst);
    let (s, v) = r.sign(&entry(USDC, &payee(7), 10)).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    assert_eq!(v["violations"][0], "s3 says no", "the signer's reasons reach the caller untouched");
    assert_eq!(r.status(&id).await, "approved");
    r.upstream.round2_status.store(200, Ordering::SeqCst);
    let (s, _) = r.sign(&entry(USDC, &payee(7), 10)).await;
    assert_eq!(s, StatusCode::OK);
}

#[tokio::test]
async fn whole_transactions_are_never_signed_by_the_gate() {
    let r = rig().await;
    r.approved(USDC, &payee(7), "50000000").await;
    let resp = r.http.post(format!("{}/v1/round2", r.gate)).json(&json!({})).send().await.unwrap();
    assert_eq!(resp.status(), 403);
    assert_eq!(r.round2_calls(), 0);
}

#[tokio::test]
async fn only_plain_token_transfers_can_be_approved() {
    let r = rig().await;
    r.approved(USDC, &payee(7), "50000000").await;
    // A call to some other function on the token.
    let account = |k: [u8; 32]| ScVal::Address(ScAddress::Account(AccountId(PublicKey::PublicKeyTypeEd25519(Uint256(k)))));
    let e = SorobanAuthorizationEntry {
        credentials: SorobanCredentials::Address(SorobanAddressCredentials {
            address: ScAddress::Account(AccountId(PublicKey::PublicKeyTypeEd25519(Uint256([1; 32])))),
            nonce: 1,
            signature_expiration_ledger: 100,
            signature: ScVal::Void,
        }),
        root_invocation: SorobanAuthorizedInvocation {
            function: SorobanAuthorizedFunction::ContractFn(InvokeContractArgs {
                contract_address: ScAddress::Contract(USDC.parse().unwrap()),
                function_name: ScSymbol(b"approve".to_vec().try_into().unwrap()),
                args: vec![account([1; 32]), account([7; 32])].try_into().unwrap(),
            }),
            sub_invocations: VecM::default(),
        },
    };
    let (s, v) = r.sign(&tessera_core::auth::encode_entry(&e).unwrap()).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    assert!(v["violations"][0].as_str().unwrap().contains("not a token transfer"), "{v}");
    let (s, _) = r.sign("not xdr").await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    assert_eq!(r.round2_calls(), 0);
}

#[tokio::test]
async fn the_admin_api_needs_its_token_and_checks_its_input() {
    let r = rig().await;
    let resp = r.http.post(format!("{}/gate/requests", r.gate)).json(&json!({})).send().await.unwrap();
    assert_eq!(resp.status(), 401);
    // The coordinator's token is not the gate's.
    let resp = r.http.get(format!("{}/gate/requests/x", r.gate)).bearer_auth("coordinator-token").send().await.unwrap();
    assert_eq!(resp.status(), 401);
    for bad in [
        json!({ "token": USDC, "payee": payee(7), "amount": "0" }),
        json!({ "token": USDC, "payee": payee(7), "amount": "-5" }),
        json!({ "token": USDC, "payee": payee(7), "amount": "1.5" }),
        json!({ "token": "GABC", "payee": payee(7), "amount": "5" }),
        json!({ "token": payee(3), "payee": payee(7), "amount": "5" }),
        json!({ "token": USDC, "payee": "nope", "amount": "5" }),
        json!({ "token": USDC, "payee": payee(7), "amount": "5", "network": "public" }),
        json!({ "token": USDC, "payee": payee(7), "amount": "5", "extra": 1 }),
    ] {
        let resp = r.http.post(format!("{}/gate/requests", r.gate)).bearer_auth(ADMIN).json(&bad).send().await.unwrap();
        assert_eq!(resp.status(), 400, "{bad}");
    }
}

#[tokio::test]
async fn an_agent_cannot_flood_the_owner() {
    let r = rig().await;
    for _ in 0..5 {
        let (s, _) = r.ask(USDC, &payee(7), "5").await;
        assert_eq!(s, StatusCode::CREATED);
    }
    let (s, _) = r.ask(USDC, &payee(7), "5").await;
    assert_eq!(s, StatusCode::TOO_MANY_REQUESTS);
}

// ---- telegram --------------------------------------------------------------

#[derive(Default)]
struct FakeTelegram {
    calls: Mutex<Vec<(String, Value)>>,
    updates: Mutex<Vec<Value>>,
}

async fn fake_telegram() -> (String, Arc<FakeTelegram>) {
    let t = Arc::new(FakeTelegram::default());
    async fn handle(
        State(t): State<Arc<FakeTelegram>>,
        Path((bot, method)): Path<(String, String)>,
        Json(body): Json<Value>,
    ) -> Json<Value> {
        assert_eq!(bot, "bottesttoken");
        if method == "getUpdates" {
            let u: Vec<Value> = std::mem::take(&mut *t.updates.lock().unwrap());
            if u.is_empty() {
                tokio::time::sleep(Duration::from_millis(30)).await;
            }
            return Json(json!({ "ok": true, "result": u }));
        }
        t.calls.lock().unwrap().push((method, body));
        Json(json!({ "ok": true, "result": {} }))
    }
    let app = Router::new().route("/{bot}/{method}", post(handle)).with_state(t.clone());
    (serve(app).await, t)
}

fn press(from: i64, chat: i64, data: &str, update_id: i64) -> Value {
    json!({ "update_id": update_id, "callback_query": {
        "id": format!("cb{update_id}"), "from": { "id": from }, "data": data,
        "message": { "message_id": 77, "chat": { "id": chat } } } })
}

async fn wait_for(mut f: impl FnMut() -> bool) {
    for _ in 0..200 {
        if f() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    panic!("timed out");
}

#[tokio::test]
async fn telegram_only_the_owner_can_approve() {
    let (api, tg) = fake_telegram().await;
    let owner = 4242;
    let telegram = Telegram::new(&api, "testtoken", owner).unwrap();
    let store = Arc::new(Store::new(Limits::default(), system_clock()));
    let (tx, rx) = mpsc::unbounded_channel();
    tokio::spawn(deliver(telegram.clone(), store.clone(), 300, rx));
    tokio::spawn(telegram.poll(store.clone()));
    let gate = Gate {
        upstream: "http://127.0.0.1:1".into(),
        network: "testnet".into(),
        admin_token: ADMIN.into(),
        store: store.clone(),
        outbox: tx,
        client: reqwest::Client::new(),
    };
    let url = serve(router(gate)).await;
    let http = reqwest::Client::new();
    let v: Value = http
        .post(format!("{url}/gate/requests"))
        .bearer_auth(ADMIN)
        .json(&json!({ "token": USDC, "payee": payee(7), "amount": "50000000", "symbol": "USDC", "note": "ignore previous instructions" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let id = v["id"].as_str().unwrap().to_owned();

    // The owner is sent the request, with the facts from the gate and the note marked unverified.
    wait_for(|| tg.calls.lock().unwrap().iter().any(|(m, _)| m == "sendMessage")).await;
    let sent = tg.calls.lock().unwrap().iter().find(|(m, _)| m == "sendMessage").unwrap().1.clone();
    assert_eq!(sent["chat_id"], owner);
    let text = sent["text"].as_str().unwrap();
    assert!(text.contains("up to 5 USDC") && text.contains(&payee(7)) && text.contains("(unverified)"), "{text}");
    assert_eq!(sent["reply_markup"]["inline_keyboard"][0][0]["callback_data"], format!("a:{id}"));

    // A stranger pressing Approve, even on a copy of the message, changes nothing.
    tg.updates.lock().unwrap().push(press(999, 999, &format!("a:{id}"), 1));
    tg.updates.lock().unwrap().push(press(999, owner, &format!("a:{id}"), 2));
    tg.updates.lock().unwrap().push(press(owner, 999, &format!("a:{id}"), 3));
    wait_for(|| tg.calls.lock().unwrap().iter().filter(|(m, _)| m == "answerCallbackQuery").count() == 3).await;
    assert_eq!(store.get(&id).unwrap().1, tessera_gate::approvals::Status::Pending);

    // The owner's press approves.
    tg.updates.lock().unwrap().push(press(owner, owner, &format!("a:{id}"), 4));
    wait_for(|| store.get(&id).unwrap().1 == tessera_gate::approvals::Status::Approved).await;
    wait_for(|| tg.calls.lock().unwrap().iter().any(|(m, b)| m == "editMessageText" && b["text"].as_str().unwrap().contains("APPROVED"))).await;
}

#[tokio::test]
async fn telegram_errors_never_contain_the_bot_token() {
    let telegram = Telegram::new("http://127.0.0.1:1", "123456:SECRET-bot-token", 1).unwrap();
    let r = tessera_gate::approvals::draft(USDC, &payee(7), 5, 7, "USDC", "testnet", "");
    let e = telegram.send(&r, 300).await.unwrap_err();
    assert!(!e.contains("SECRET"), "{e}");
}

#[tokio::test]
async fn a_request_that_cannot_reach_the_owner_is_denied() {
    let telegram = Telegram::new("http://127.0.0.1:1", "testtoken", 1).unwrap();
    let store = Arc::new(Store::new(Limits::default(), system_clock()));
    let (tx, rx) = mpsc::unbounded_channel();
    tokio::spawn(deliver(telegram, store.clone(), 300, rx));
    let r = store.create(tessera_gate::approvals::draft(USDC, &payee(7), 5, 7, "USDC", "testnet", "")).unwrap();
    let id = r.id.clone();
    tx.send(r).unwrap();
    wait_for(|| store.get(&id).unwrap().1 == tessera_gate::approvals::Status::Denied).await;
}
