# Anti-scalping, bots, and fair sale

The artist sets the rules. The serf enforces the ones that can be enforced in software, and admits the ones that cannot.

## Rules the artist can set

- **Face-value resale.** A listing above the face paid is rejected.
- **Cap.** Resale may go up to a basis-point cap, for example 110% of face.
- **Royalty.** A share of a permitted resale returns to the artist payout wallet.
- **Transfer window.** Transfers open and close at stated times.
- **Lock.** Transfers stay closed, including until the event, if the artist chooses that. Disclose it before sale. Some places restrict how far a lock can go.
- **Purchase limits.** Per wallet and per identity hash, checked at mint.

Backstage passes do not transfer. They were handed to a person, not listed.

## Bot resistance in this POC

- Request rate limits on the demo server.
- Per-wallet and per-identity caps on chain.
- Drawing mode for a hot show, so the sale is not a speed contest.
- Stripe Radar, if the operator uses Stripe test or live keys on a real Stripe account. The POC does not configure Radar rules for you.
- Optional queue: the drawing is the queue this demo actually implements.

## Proof of personhood

The default is non-KYC. The identity handle is a hash of the email the fan typed. That stops the laziest duplicate checkout. It does not stop a person with a stack of inboxes.

Stripe Identity is an optional mode for an operator who accepts the privacy and compliance cost of document checks. It is not wired as a requirement in this demo.

A stronger non-KYC check, such as a proof-of-personhood credential, can be added later as another identity hash source. This repository does not ship one.

## Tradeoffs

| Control | Helps | Costs |
| --- | --- | --- |
| Wallet cap | Casual multi-buy | Easy to evade with more wallets |
| Email hash cap | Duplicate checkouts | Weak identity, privacy-sensitive |
| Drawing | Removes the bot footrace | Most entrants still lose; needs a public random source |
| Transfer lock | Removes resale profit | Fans cannot give a ticket away |
| Face-value cap | Keeps resale near the posted price | Needs the gate to honor only the ledger owner |
| KYC | Stronger uniqueness | Exclusion, vendor dependence, data risk |
| Rate limit | Slows scripts | Also slows a crowded but honest onsale |

No row in that table is a complete answer. A system that claims otherwise is selling a feeling.
