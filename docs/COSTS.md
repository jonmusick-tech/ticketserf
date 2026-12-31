# Mint cost: compressed tickets at purchase

TicketSerf does not mint tickets when an event is set up. Setup only estimates the tree. Each ticket is minted when it is bought, as a Metaplex Bubblegum compressed NFT. The artist desk shows the same estimate.

Figures below are the Metaplex pages as checked on 31 December 2026. They move. Re-check before treating them as a budget. This proof of concept stays on devnet or a local validator, and the GitHub Pages demo records a dry-run leaf instead of sending a transaction.

## Published tree rent

Tree rent is paid once, when the tree is created. Capacity is `2^maxDepth`. Recommended configurations from [Creating Bubblegum Trees](https://www.metaplex.com/docs/smart-contracts/bubblegum-v2/create-trees):

| Leaves | Depth | Canopy | Buffer | Tree rent | Rent per leaf |
| --- | --- | --- | --- | --- | --- |
| 16,384 | 14 | 8 | 64 | 0.3358 SOL | 0.00002550 SOL |
| 65,536 | 16 | 10 | 64 | 0.7069 SOL | 0.00001579 SOL |
| 262,144 | 18 | 12 | 64 | 2.1042 SOL | 0.00001303 SOL |
| 1,048,576 | 20 | 13 | 1024 | 8.5012 SOL | 0.00001311 SOL |
| 16,777,216 | 24 | 15 | 2048 | 26.1201 SOL | 0.00000656 SOL |

The [Bubblegum v2 FAQ](https://www.metaplex.com/docs/smart-contracts/bubblegum-v2/faq), updated 23 December 2026, rounds the same idea to about 0.34 SOL for 16,384 leaves, about 8.50 SOL for about 1 million, and about 26.12 SOL for about 16 million. That FAQ also says minting after the tree exists costs only transaction fees. The protocol-fee page is the newer figure for the create instruction, and the desk uses that fee plus the recommended-configuration table.

A 107,601-seat demo bowl needs the 131,072-leaf tree. That row is not in the recommended table. The desk uses 1.42 SOL as a straight interpolation between the published 65,536 and 262,144 rents, and labels it an estimate.

## Per-ticket fees

[Protocol fees](https://www.metaplex.com/docs/protocol-fees), as of 29 September 2026:

| Instruction | Fee |
| --- | --- |
| Bubblegum v2 Create | 0.00009 SOL |
| Bubblegum v2 Transfer | 0.000006 SOL |

The estimator adds one Solana signature fee of 0.000005 SOL per mint. A purchase therefore shows about 0.000095 SOL per ticket, plus the one-time tree rent. Nothing is charged for an unsold seat.

## What the demo does

- Creating an event does not mint a leaf and does not create a tree on chain.
- Buying a seat records a compressed leaf index on the ticket. The server logs a dry-run Bubblegum mint. The Pages demo does the same in the browser ledger.
- The existing Anchor ticket account still enforces the seat, the resale rule, and the punch, because a gate cannot wait on a DAS indexer. The compressed leaf is the cheap collectible that a production mint would write at purchase.
- Reads of real leaves need a DAS indexer. This repository does not require one.

## Protocol fee

The TicketSerf protocol fee in the demo is 5,000 lamports. The program refuses a protocol fee above 50,000 lamports. The fan sees face plus that dust fee. Card processing is a separate rail cost, described in [docs/REFUNDS.md](REFUNDS.md).
