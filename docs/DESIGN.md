# Design

The UI lives on a design canvas:
[Tessera Agent Pay UI](https://claude.ai/artifact/NgNAqWmByak1SJVMTGTrkG)
(private to the owner until shared). It has three artboards:

| Artboard | What it is | State |
|---|---|---|
| Landing page | Public page for the submission and the repo | Current look |
| Owner console | Desktop page: today's budget, the payment waiting for approval, payment history, the three signers | Earlier, softer look; to be brought in line with the landing page |
| Approve on phone | The screen a Telegram link opens: decoded amount and payee, Approve or Deny | Earlier look; same |

## The idea

Tessera means a mosaic tile, and Tessera's mark is four tiles. Agent Pay draws
everything from tiles instead of cards, charts or gradients:

- **A payment is a tile.** The landing page opens on a wall of tiles, one per
  payment, with the headline set in a gap cut out of it.
- **A signer is a tile.** Every payment shows three small squares, one per
  signer, filled when that signer signed: 1 and 2 for automatic payments, 1 and 3
  for ones the owner approved, none for refusals.
- **The auto budget is a mosaic.** On the console, 200 tiles of 0.10 USDC make up
  the day's 20 USDC auto budget.

## Tokens

| Token | Value | Used for |
|---|---|---|
| Ground | `#EEECF4` | Page background (cool, not cream) |
| Ink | `#14121F` | Text, rules, approved-by-you tiles, primary button |
| Violet | `#6D4AFF` | Paid automatically; Tessera's brand violet |
| Lilac | `#B9A9FF` | Earlier or secondary spend |
| Empty tile | `#DEDAE8` | Unused budget, quiet tiles |
| Refused | `#B42318` outline, `#8E2A1F` text | Refused payments only |
| Body grey | `#3D3A4E` | Secondary text (passes 4.5:1 on the ground) |

Type:

- **Big Shoulders Display** (800, 900) for headings and large amounts, set big and tight.
- **Funnel Sans** (400–600) for everything else, with tabular figures for amounts.

## Rules

- No rounded cards, drop shadows, gradient washes, emoji, all-caps labels or
  monospace labels. Structure comes from the tile grid and 1–2 px rules.
- Red appears only for refusals.
- Amounts and payees shown for approval are what the signer decoded from the
  payment; the agent's own reason is always labelled as not verified.
- Every page works at phone width; touch targets are at least 44 px.

## Getting it into code

The canvas can export each artboard as HTML (Share › Export). The planned
`demo/web` (console) and the landing page should be built from these
artboards and these tokens; update this file when the look changes.
