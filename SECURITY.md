# Security policy

Tessera Agent Pay moves funds on an agent's behalf, so treat any way to get a
payment signed that the policies or the owner should refuse as critical.

## Reporting

Report vulnerabilities privately through
[GitHub security advisories](https://github.com/samjay8/tessera-agent-pay/security/advisories/new).
Do not open a public issue.

In scope, most severe first:

1. Getting the group to sign a payment above S1's ceiling, or to a payee or
   token the policies don't allow.
2. Getting a payment over the auto budget signed without the owner's approval,
   or with an approval meant for a different payee, amount or token.
3. Making Agent Pay pay more than the agent's `max_price`, or pay twice for one
   request.
4. Leaking a coordinator token, bot token or share passphrase.

Vulnerabilities in the signers or coordinator themselves belong to
[Use-Tessera/tessera](https://github.com/Use-Tessera/tessera/security).

## Status

Testnet only. Not audited.
