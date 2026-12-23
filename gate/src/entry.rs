//! What a signing request would actually pay, read from the authorization entry itself.

use tessera_core::auth;
use tessera_policy::{AuthCall, AuthIntent};

/// The payment an authorization entry authorizes.
#[derive(Debug, PartialEq, Eq)]
pub struct Payment {
    /// Token contract.
    pub token: String,
    /// Recipient.
    pub payee: String,
    /// Total amount in the token's smallest unit.
    pub amount: i128,
}

/// Decodes `auth_entry` and returns the single payment it authorizes.
///
/// Strict on purpose: every call in the entry must be a SEP-41 `transfer` of
/// the same token to the same payee. Anything else (other functions, contract
/// deployment, a second payee) is refused, because the owner approved a
/// payment, not a contract call.
pub fn payment(auth_entry: &str) -> Result<Payment, String> {
    let entry = auth::decode_entry(auth_entry).map_err(|e| e.to_string())?;
    let intent = AuthIntent::from_entry(&entry)
        .ok_or_else(|| "only address-credential authorization entries can be approved".to_string())?;
    let mut found: Option<Payment> = None;
    for (i, call) in intent.calls.iter().enumerate() {
        let AuthCall::Contract { contract, function, transfer } = call else {
            return Err(format!("call {i}: deploying a contract is not a payment"));
        };
        let Some(t) = transfer.as_ref().filter(|_| function == "transfer") else {
            return Err(format!("call {i}: {function} on {contract} is not a token transfer"));
        };
        if t.amount <= 0 {
            return Err(format!("call {i}: transfer amount must be positive"));
        }
        match &mut found {
            None => found = Some(Payment { token: contract.clone(), payee: t.to.clone(), amount: t.amount }),
            Some(p) if p.token == *contract && p.payee == t.to => {
                p.amount = p.amount.checked_add(t.amount).ok_or("transfer amounts overflow")?;
            }
            Some(_) => return Err(format!("call {i}: entry pays more than one token or payee")),
        }
    }
    found.ok_or_else(|| "entry authorizes no calls".to_string())
}
