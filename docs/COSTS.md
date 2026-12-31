# Mint cost: why compressed tickets

TicketSerf issues one ticket per discrete seat. A room with 20,000 seats cannot afford a rent-paying account for every stub if the goal is dust-level issuance. This note records the choice and the proof-of-concept compromise.

## Published per-asset costs

Figures below are the Metaplex protocol pages as of late 2026. They move. Re-check before treating them as a budget.

| Standard | What sits on chain | Approximate mint cost | Source |
| --- | --- | --- | --- |
| Token Metadata | Mint, metadata, token account | about 0.022 SOL, plus a 0.01 SOL protocol fee | [Metaplex Core overview](https://www.metaplex.com/docs/smart-contracts/core), [protocol fees](https://www.metaplex.com/docs/protocol-fees) |
| Metaplex Core | One asset account | about 0.003 SOL, plus a 0.0015 SOL create fee | same |
| Bubblegum compressed NFT | A leaf hash in a shared Merkle tree | about 0.000005–0.00001 SOL at large tree sizes, plus Bubblegum v2 create fee of 0.00009 SOL | [Bubblegum v2 overview](https://www.metaplex.com/docs/smart-contracts/bubblegum-v2), [protocol fees](https://www.metaplex.com/docs/protocol-fees) |

A depth-14 tree (16,384 leaves) is published at about 0.34 SOL of rent, paid once. A depth-20 tree (about 1 million leaves) is published at about 8.5 SOL. See the Bubblegum cost discussion in Metaplex docs and the tree-size notes those pages cite.

## Choice

**Production path: Bubblegum v2 compressed NFTs.** Per ticket, that is the lowest published mint cost, and Bubblegum v2 adds freeze, soulbound, and Core-collection hooks that a ticket actually wants. The trade is operational: reads need a DAS indexer, and transfers need a fresh Merkle proof.

**This proof of concept** enforces seat ownership, resale rules, and the punch in the TicketSerf Anchor program. Each ticket is a program account so a local validator can test mint, transfer, and double-punch without a DAS provider. That account costs rent, closer to a small Core-like footprint than to a compressed leaf. The demo UI also renders the collectible ticket art from event data.

The honest split:

- Rules and entry live in the program, because a gate cannot wait on an indexer to learn that a ticket was already punched.
- The cheap collectible, at production scale, should be a Bubblegum v2 leaf whose metadata URI points at the event art and whose leaf owner matches the program ticket owner.
- Core remains the fallback when a deployment needs broad wallet display today and the room is small. Bubblegum v2 wallet transfer support was still uneven in the Metaplex compatibility table when this was written.

## Fees in the product

The protocol fee in the demo is 5,000 lamports. The program refuses a protocol fee above 50,000 lamports. The fan sees the all-in price first: face plus that dust fee. Card processing, if an operator turns on Stripe test mode, is a separate cost of the payment rail and must be disclosed by whoever operates the checkout.

## What this POC does not yet mint

The local demo does not require a DAS indexer. Compressed minting is specified here and left as the production mint path until an operator runs Bubblegum against a cluster that can index leaves. The program tests cover the rules that must hold even after that mint path is wired: one seat, one owner, one punch.
