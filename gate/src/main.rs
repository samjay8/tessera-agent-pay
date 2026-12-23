//! `tessera-gate`: configuration from the environment, then serve.
//!
//! GATE_TOKEN            bearer token for /gate/* (required)
//! GATE_UPSTREAM         the signer behind the gate (default http://127.0.0.1:7403)
//! GATE_LISTEN           where to listen (default 127.0.0.1:7423)
//! GATE_NETWORK          network name, as in the signer config (default testnet)
//! TELEGRAM_BOT_TOKEN    from @BotFather (required)
//! OWNER_CHAT_ID         the owner's Telegram user id; the only account that can approve (required)
//! GATE_TELEGRAM_API     default https://api.telegram.org
//! GATE_PENDING_TTL      seconds the owner has to answer (default 300)
//! GATE_APPROVAL_TTL     seconds an approval stays usable (default 600)

use std::sync::Arc;
use std::time::Duration;

use tessera_gate::approvals::{Limits, Store, system_clock};
use tessera_gate::telegram::{Telegram, deliver};
use tessera_gate::{Gate, router};
use tokio::sync::mpsc;

fn need(name: &str) -> String {
    std::env::var(name).unwrap_or_else(|_| {
        eprintln!("tessera-gate: {name} is required");
        std::process::exit(2);
    })
}

fn num(name: &str, default: u64) -> u64 {
    std::env::var(name).ok().and_then(|v| v.parse().ok()).unwrap_or(default)
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt().with_env_filter(tracing_subscriber::EnvFilter::from_default_env()).init();
    let admin_token = need("GATE_TOKEN");
    let bot = need("TELEGRAM_BOT_TOKEN");
    let owner: i64 = need("OWNER_CHAT_ID").parse().unwrap_or_else(|_| {
        eprintln!("tessera-gate: OWNER_CHAT_ID must be a number");
        std::process::exit(2);
    });
    let api = std::env::var("GATE_TELEGRAM_API").unwrap_or_else(|_| "https://api.telegram.org".into());
    let listen = std::env::var("GATE_LISTEN").unwrap_or_else(|_| "127.0.0.1:7423".into());
    let limits = Limits {
        pending_ttl: num("GATE_PENDING_TTL", 300),
        approval_ttl: num("GATE_APPROVAL_TTL", 600),
        ..Limits::default()
    };

    let store = Arc::new(Store::new(limits, system_clock()));
    let (tx, rx) = mpsc::unbounded_channel();
    let tg = Telegram::new(&api, &bot, owner).unwrap_or_else(|e| {
        eprintln!("tessera-gate: {e}");
        std::process::exit(2);
    });
    tokio::spawn(deliver(tg.clone(), store.clone(), limits.pending_ttl, rx));
    tokio::spawn(tg.poll(store.clone()));

    let gate = Gate {
        upstream: std::env::var("GATE_UPSTREAM").unwrap_or_else(|_| "http://127.0.0.1:7403".into()),
        network: std::env::var("GATE_NETWORK").unwrap_or_else(|_| "testnet".into()),
        admin_token,
        store,
        outbox: tx,
        client: reqwest::Client::builder().timeout(Duration::from_secs(30)).build().expect("http client"),
    };
    let listener = tokio::net::TcpListener::bind(&listen).await.unwrap_or_else(|e| {
        eprintln!("tessera-gate: cannot listen on {listen}: {e}");
        std::process::exit(2);
    });
    tracing::info!("tessera-gate listening on {listen}, upstream {}", gate.upstream);
    axum::serve(listener, router(gate)).await.expect("serve");
}
