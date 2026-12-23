//! Telegram: send the owner an approval request, read their button press.
//!
//! Long polling, no webhook, so nothing listens on the internet. Only a
//! button press from the owner's account in the owner's chat counts.

use std::sync::Arc;
use std::time::Duration;

use serde_json::{Value, json};
use tokio::sync::mpsc;

use crate::approvals::{Request, Store};

/// A configured bot and the one chat it answers to.
#[derive(Clone)]
pub struct Telegram {
    client: reqwest::Client,
    /// `https://api.telegram.org/bot<token>`. Never logged.
    base: String,
    owner: i64,
}

fn clean(e: reqwest::Error) -> String {
    // reqwest errors carry the URL, and the URL carries the bot token.
    e.without_url().to_string()
}

/// The text the owner reads before pressing a button.
pub fn message(r: &Request, pending_ttl: u64) -> String {
    let amount = tessera_policy::format_units(r.amount, r.decimals);
    let note: String = r.note.chars().filter(|c| !c.is_control()).take(200).collect();
    let mut t = format!(
        "Payment approval needed\n\nPay up to {amount} {sym}\nTo: {payee}\nToken contract: {token}\nNetwork: {net}\n",
        sym = r.symbol,
        payee = r.payee,
        token = r.token,
        net = r.network,
    );
    if !note.is_empty() {
        t.push_str(&format!("\nAgent says (unverified): {note}\n"));
    }
    t.push_str(&format!(
        "\nYour answer is valid for {} min. An approval is single-use and covers only this token, payee and amount.",
        pending_ttl / 60
    ));
    t
}

impl Telegram {
    /// `api` is `https://api.telegram.org` unless testing.
    pub fn new(api: &str, bot_token: &str, owner: i64) -> Result<Self, String> {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(45))
            .build()
            .map_err(clean)?;
        Ok(Self { client, base: format!("{}/bot{bot_token}", api.trim_end_matches('/')), owner })
    }

    async fn call(&self, method: &str, body: Value) -> Result<Value, String> {
        let resp = self.client.post(format!("{}/{method}", self.base)).json(&body).send().await.map_err(clean)?;
        let status = resp.status();
        let v: Value = resp.json().await.map_err(clean)?;
        if !status.is_success() || v.get("ok") != Some(&Value::Bool(true)) {
            let d = v.get("description").and_then(Value::as_str).unwrap_or("no description");
            return Err(format!("telegram {method} failed ({status}): {d}"));
        }
        Ok(v)
    }

    /// Sends the request to the owner with Approve and Deny buttons.
    pub async fn send(&self, r: &Request, pending_ttl: u64) -> Result<(), String> {
        self.call(
            "sendMessage",
            json!({
                "chat_id": self.owner,
                "text": message(r, pending_ttl),
                "reply_markup": { "inline_keyboard": [[
                    { "text": "Approve", "callback_data": format!("a:{}", r.id) },
                    { "text": "Deny", "callback_data": format!("d:{}", r.id) },
                ]]},
            }),
        )
        .await
        .map(|_| ())
    }

    /// Reads updates forever and applies the owner's button presses to `store`.
    pub async fn poll(self, store: Arc<Store>) {
        let mut offset: i64 = 0;
        loop {
            let got = self
                .call("getUpdates", json!({ "offset": offset, "timeout": 25, "allowed_updates": ["callback_query"] }))
                .await;
            let updates = match got {
                Ok(v) => v.get("result").and_then(Value::as_array).cloned().unwrap_or_default(),
                Err(e) => {
                    tracing::warn!("{e}");
                    tokio::time::sleep(Duration::from_secs(3)).await;
                    continue;
                }
            };
            for u in updates {
                if let Some(id) = u.get("update_id").and_then(Value::as_i64) {
                    offset = offset.max(id.saturating_add(1));
                }
                self.handle(&store, &u).await;
            }
        }
    }

    async fn handle(&self, store: &Store, update: &Value) {
        let Some(cb) = update.get("callback_query") else { return };
        let cb_id = cb.get("id").and_then(Value::as_str).unwrap_or_default();
        let from = cb.pointer("/from/id").and_then(Value::as_i64);
        let chat = cb.pointer("/message/chat/id").and_then(Value::as_i64);
        if from != Some(self.owner) || chat != Some(self.owner) {
            tracing::warn!("ignored a button press from someone other than the owner");
            let _ = self.call("answerCallbackQuery", json!({ "callback_query_id": cb_id, "text": "Not allowed." })).await;
            return;
        }
        let data = cb.get("data").and_then(Value::as_str).unwrap_or_default();
        let Some((verb, id)) = data.split_once(':') else { return };
        let approve = match verb {
            "a" => true,
            "d" => false,
            _ => return,
        };
        let (answer, outcome) = match store.decide(id, approve) {
            Ok(_) if approve => ("Approved.".to_string(), "APPROVED"),
            Ok(_) => ("Denied.".to_string(), "DENIED"),
            Err(e) => (format!("Not applied: {e}."), "NOT APPLIED"),
        };
        let _ = self.call("answerCallbackQuery", json!({ "callback_query_id": cb_id, "text": answer })).await;
        if let (Some(mid), Some((r, _))) = (cb.pointer("/message/message_id").and_then(Value::as_i64), store.get(id)) {
            let text = format!("{}\n\n{outcome}", message(&r, 0).lines().take(6).collect::<Vec<_>>().join("\n"));
            let _ = self
                .call("editMessageText", json!({ "chat_id": self.owner, "message_id": mid, "text": text }))
                .await;
        }
    }
}

/// Forwards new requests from the gate to the owner. A request that cannot be
/// delivered is denied so the agent is not left waiting.
pub async fn deliver(tg: Telegram, store: Arc<Store>, pending_ttl: u64, mut rx: mpsc::UnboundedReceiver<Request>) {
    while let Some(r) = rx.recv().await {
        if let Err(e) = tg.send(&r, pending_ttl).await {
            tracing::error!("could not reach the owner: {e}");
            let _ = store.decide(&r.id, false);
        }
    }
}
