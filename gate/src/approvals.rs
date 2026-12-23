//! Approval requests and their lifecycle.
//!
//! A request is created by the agent's tool (through the admin API), shown to
//! the owner, and approved or denied from the owner's Telegram chat only. An
//! approval is bound to one token, one payee, one network and a maximum amount.
//! It is valid for a short time and can be used exactly once.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;

/// Where a request is in its life.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    /// Waiting for the owner.
    Pending,
    /// The owner approved; not used yet.
    Approved,
    /// The owner said no.
    Denied,
    /// Nobody answered in time, or the approval was not used in time.
    Expired,
    /// The approval was spent on a signature.
    Used,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum State {
    Pending,
    Approved,
    InUse,
    Used,
    Denied,
}

/// What the owner is asked to approve.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Request {
    /// Random identifier.
    pub id: String,
    /// Token contract (`C…`).
    pub token: String,
    /// Recipient (`G…` or `C…`).
    pub payee: String,
    /// Maximum amount, in the token's smallest unit.
    pub amount: i128,
    /// Token decimals, for display.
    pub decimals: u32,
    /// Token symbol, for display.
    pub symbol: String,
    /// Network name the signer is configured for.
    pub network: String,
    /// What the agent says this is for. Unverified; shown as such.
    pub note: String,
    created: u64,
    decided: Option<u64>,
    state: State,
}

/// Limits on the store.
#[derive(Clone, Copy, Debug)]
pub struct Limits {
    /// Seconds the owner has to answer.
    pub pending_ttl: u64,
    /// Seconds an approval stays usable.
    pub approval_ttl: u64,
    /// Requests that may wait at once, so an agent cannot flood the chat.
    pub max_pending: usize,
}

impl Default for Limits {
    fn default() -> Self {
        Self { pending_ttl: 300, approval_ttl: 600, max_pending: 5 }
    }
}

/// Why a request could not be created or decided.
#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    /// Too many requests already wait.
    TooMany,
    /// No such request.
    Unknown,
    /// The request is not pending (already decided, used or expired).
    NotPending(Status),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::TooMany => write!(f, "too many approval requests are waiting"),
            Error::Unknown => write!(f, "unknown request"),
            Error::NotPending(s) => write!(f, "request is already {s:?}"),
        }
    }
}

/// Time source in unix seconds.
pub type Clock = Arc<dyn Fn() -> u64 + Send + Sync>;

/// The wall clock.
pub fn system_clock() -> Clock {
    Arc::new(|| SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0))
}

/// All requests, in memory. A restart forgets them, which fails closed.
pub struct Store {
    inner: Mutex<HashMap<String, Request>>,
    limits: Limits,
    clock: Clock,
}

impl Store {
    /// An empty store.
    pub fn new(limits: Limits, clock: Clock) -> Self {
        Self { inner: Mutex::new(HashMap::new()), limits, clock }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, Request>> {
        self.inner.lock().unwrap_or_else(|p| p.into_inner())
    }

    fn status_of(&self, r: &Request, now: u64) -> Status {
        match r.state {
            State::Pending if now.saturating_sub(r.created) > self.limits.pending_ttl => Status::Expired,
            State::Pending => Status::Pending,
            State::Approved if now.saturating_sub(r.decided.unwrap_or(0)) > self.limits.approval_ttl => Status::Expired,
            State::Approved | State::InUse => Status::Approved,
            State::Used => Status::Used,
            State::Denied => Status::Denied,
        }
    }

    /// Opens a request. Returns its id.
    pub fn create(&self, mut r: Request) -> Result<Request, Error> {
        let now = (self.clock)();
        let mut map = self.lock();
        map.retain(|_, v| now.saturating_sub(v.created) < 3600);
        let waiting = map.values().filter(|v| self.status_of(v, now) == Status::Pending).count();
        if waiting >= self.limits.max_pending {
            return Err(Error::TooMany);
        }
        let mut raw = [0u8; 12];
        getrandom::fill(&mut raw).map_err(|_| Error::TooMany)?;
        r.id = hex::encode(raw);
        r.created = now;
        r.decided = None;
        r.state = State::Pending;
        map.insert(r.id.clone(), r.clone());
        Ok(r)
    }

    /// The request and its current status.
    pub fn get(&self, id: &str) -> Option<(Request, Status)> {
        let now = (self.clock)();
        let map = self.lock();
        map.get(id).map(|r| (r.clone(), self.status_of(r, now)))
    }

    /// The owner's answer. Only a pending request can be decided.
    pub fn decide(&self, id: &str, approve: bool) -> Result<Request, Error> {
        let now = (self.clock)();
        let mut map = self.lock();
        let r = map.get_mut(id).ok_or(Error::Unknown)?;
        let status = self.status_of(r, now);
        if status != Status::Pending {
            return Err(Error::NotPending(status));
        }
        r.state = if approve { State::Approved } else { State::Denied };
        r.decided = Some(now);
        Ok(r.clone())
    }

    /// Takes an approval that covers this payment, marking it in use.
    ///
    /// The token, payee and network must match exactly and the approved
    /// amount must be at least `amount`. Of several matches the smallest
    /// sufficient one is taken. Call [`Store::finish`] when the signature
    /// share was released, or [`Store::release`] when it was not.
    pub fn claim(&self, token: &str, payee: &str, network: &str, amount: i128) -> Option<String> {
        let now = (self.clock)();
        let mut map = self.lock();
        let id = map
            .values()
            .filter(|r| {
                r.state == State::Approved
                    && self.status_of(r, now) == Status::Approved
                    && r.token == token
                    && r.payee == payee
                    && r.network == network
                    && r.amount >= amount
            })
            .min_by_key(|r| (r.amount, r.decided))
            .map(|r| r.id.clone())?;
        map.get_mut(&id)?.state = State::InUse;
        Some(id)
    }

    /// The signature share was released: the approval is spent.
    pub fn finish(&self, id: &str) {
        if let Some(r) = self.lock().get_mut(id) {
            r.state = State::Used;
        }
    }

    /// No share was released: the approval can be used again until it expires.
    pub fn release(&self, id: &str) {
        if let Some(r) = self.lock().get_mut(id)
            && r.state == State::InUse
        {
            r.state = State::Approved;
        }
    }
}

/// A fresh, undecided request to hand to [`Store::create`].
pub fn draft(token: &str, payee: &str, amount: i128, decimals: u32, symbol: &str, network: &str, note: &str) -> Request {
    Request {
        id: String::new(),
        token: token.into(),
        payee: payee.into(),
        amount,
        decimals,
        symbol: symbol.into(),
        network: network.into(),
        note: note.into(),
        created: 0,
        decided: None,
        state: State::Pending,
    }
}
