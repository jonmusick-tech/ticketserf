# TicketSerf

**Serving fans, not fees.**

TicketSerf is an open-source proof of concept for event ticketing. The software is the serf: it carries seats, rules, and door checks for fans and artists. It does not own the room, the show, or the fan.

This repository is a working demo on Solana **devnet or a local validator**. It does not use mainnet, real funds, or committed private keys. Card checkout uses Stripe **test** mode, and falls back to a logged dry-run when no test key is set.

Sample artists and rooms only: The Lantern Hours, Marisol Venn, Copper Kite, Northline Assembly, Harborlight Hall, Redcedar Amphitheater, and The Foundry Room.

## What works

- Discrete seats with an all-in price: face plus a dust protocol fee.
- Artist resale rules: face value, cap, royalty, transfer window, or lock.
- Per-wallet and per-identity purchase limits.
- Group checkout: several seats, adjacent-seat suggestions, one all-in total.
- Refund policy on each event, return ticket, waitlist for sold-out shows, and cancellation refunds. SOL face value waits in escrow until the refund deadline. Card sales are modeled as Stripe Connect destination charges in test mode or dry-run.
- Send a ticket to a friend with a claim link. The friend opens an email wallet and claims it. Until then the buyer still holds it. The demo shows the link instead of sending mail.
- Drawing mode for a hot show.
- Soft wallet from an email. Sign-in opens immediately. A passkey is an optional button afterwards, and a dismissed or missing prompt leaves the wallet signed in. No seed phrase in the demo path.
- Card dry-run or Stripe test checkout, and devnet SOL purchase against the program.
- Rotating, wallet-signed gate codes, shown as a high-contrast QR. The gate can scan with the phone camera. Paste stays as a fallback.
- Installable PWA. A loaded ticket can show its rotating code with no network. The gate can check that code against a cached ticket list and sync punches later. Buying still needs a connection.
- Admission puts the ticket inside. Transfers stay locked while the holder is inside or out on a pass, and during the door window before the show.
- Re-entry for the same wallet, with artist rules for off, unlimited, or a maximum number of returns.
- Venue CSV seat import, a visual venue builder, gate-staff assignment, and entry counts. Each room opens as a map with the stage, floor, and bowl sections. Tap a section to see its seats.
- The artist desk keeps several concerts. **+ Set up concert** picks a saved venue, a demo big-venue layout, or a new CSV or seat-map import, then date, time, price tiers, refund policy, and fee setting. **Duplicate concert** copies those settings to a new date or venue. The switcher shows draft, on sale, sold out, or canceled, and the sales count.
- Sweeping desk actions ask for the event or venue name, show what will happen, and wait out a grace window. Cancelling a concert uses a red warning with the refund count, the dollars and SOL returned, the fees the artist pays, and that every fan gets emailed. The artist types the event name, waits 10 seconds, confirms again, and can undo for 15 minutes before refunds go out.
- Tickets are not minted at setup. The artist desk estimates Bubblegum tree rent and the per-ticket fee. See [docs/COSTS.md](docs/COSTS.md).
- Checkout records a split among the artist, the venue, and the promoter. See [docs/SETTLEMENT.md](docs/SETTLEMENT.md).
- Deterministic ticket art generated from event data.
- Program tests for mint, resale cap, transfer, admission, re-entry, and wallet limits.
- Browser tests for fan, artist, venue, gate, group checkout, friend claims, and an offline ticket.

## What is deliberately unfinished

- Tickets are recorded as compressed leaves at purchase. The Anchor account still enforces the seat and the punch, so local tests do not need a DAS indexer. See [docs/COSTS.md](docs/COSTS.md).
- The drawing records entries. It does not yet publish a verifiable random award.
- Squads multisig is the documented authority model. The demo signs with a local key.
- Offline gates can conflict. See [docs/GATE.md](docs/GATE.md).
- Production claim mail is documented, not wired. See [docs/CLAIMS.md](docs/CLAIMS.md).
- Legal constraints are flagged, not solved. See [docs/LEGAL.md](docs/LEGAL.md).

## Run the demo

You need Node 20+, the Solana CLI, and Anchor 1.2.2 if you want the program tests. The UI can also run against the local API without a public devnet deployment.

```bash
npm install
npm run demo
```

Then open [http://127.0.0.1:5173](http://127.0.0.1:5173).

`scripts/demo.sh` creates gitignored keypairs if they are missing, starts a local validator when one is not already running, starts the API on port 8787, and starts the site on port 5173.

Copy `.env.example` to `.env` only if you want Stripe test keys. Never commit that file. The server ignores a Stripe key that does not start with `sk_test_`. A Connect destination charge also needs `STRIPE_CONNECTED_ACCOUNT`. Without both, card checkout is a dry-run.

## Screenshots

![Shows](docs/screenshots/shows.png)

![Seat map](docs/screenshots/seat_map.png)

![Fan ticket and rotating gate code](docs/screenshots/fan_ticket.png)

![Gate admission](docs/screenshots/gate_scan.png)

![Artist desk](docs/screenshots/artist_desk.png)

![Venue desk](docs/screenshots/venue_desk.png)

## Walkthrough

1. Open **Shows**. Each card shows the all-in price before you pick a seat.
2. Open **Lantern Hours**, continue with the sample email, pick `ORCH-A1`, add the seat beside it if you want a pair, and pay by card. The checkout shows one all-in total. Without Stripe keys the server logs a dry-run and still issues the demo tickets. Buying needs a connection.
3. Open **fan**. The ticket art is generated from the event. The gate code is a high-contrast QR and rotates about every 30 seconds. Turn the brightness up for the door camera. **Send to a friend** prints a claim link. The friend opens it, continues with the email it was sent to, and the ticket moves. Until then you can still show it or take the claim back.
4. Open **gate**, clock in, and scan or paste the gate code. The first scan admits the fan and the ticket goes inside. The same code again is rejected while the ticket is inside. A pass-out scan lets the same wallet come back if the show allows re-entry.
5. Open **artist** to switch concerts, set up or duplicate a show, set resale rules, door rules, issue a backstage pass, and read sales.
6. Open **venue** to build a map or import a CSV seat map, and to see admissions.
7. Open **Marisol Venn** to enter the drawing instead of racing a buy button.
8. Copper Kite is transfer-locked in the seed data. A transfer attempt should fail until the artist opens the window.

## Tests

```bash
npm run test:program
npm run test:e2e
```

Program tests start a local validator. They do not talk to mainnet.

## Program id

The local build used for this proof of concept deployed program id `4j7E4o2CK3US3fp9xDhprusThaowipjWQEDX4a5yVVMJ` to a local validator. That id is the public key of a gitignored keypair. A fresh clone generates its own keypair and its own id unless the publisher deploys and records one.

A public devnet deployment was not completed here: the devnet faucet rate-limited the build wallet `HQoonBRdytBvKs5exVs5b6FPL7sEmjeiM4weuyBehYPC` (0 SOL). To fund and deploy later, without committing the keypair:

```bash
# Fund the gitignored wallet. The public faucet is https://faucet.solana.com
# if `solana airdrop` is still rate-limited.
solana airdrop 2 --url devnet --keypair .keys/devnet-wallet.json
anchor build
anchor deploy --provider.cluster devnet
```

Then record the program id in `Anchor.toml` and this README. This proof of concept does not ship a mainnet deployment.

The browser walkthrough uses the demo ledger, which mirrors the program rules. `npm run test:program` is what exercises mint, transfer, admission, re-entry, and the transfer lock on chain.

## Repository layout

```text
app/                 static front end
server/              checkout, rate limits, demo ledger
programs/ticketserf  on-chain rules
docs/                costs, gate, complaints, legal notes
scripts/demo.sh      one-command local demo
```

## Docs

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [docs/COSTS.md](docs/COSTS.md)
- [docs/GATE.md](docs/GATE.md)
- [docs/CLAIMS.md](docs/CLAIMS.md)
- [docs/REFUNDS.md](docs/REFUNDS.md)
- [docs/SETTLEMENT.md](docs/SETTLEMENT.md)
- [docs/ANTI_SCALPING.md](docs/ANTI_SCALPING.md)
- [docs/COMPLAINTS.md](docs/COMPLAINTS.md) — public complaints and citations
- [docs/LEGAL.md](docs/LEGAL.md) — not legal advice

## Publish

The public demo is the static front end on GitHub Pages: [https://jonmusick-tech.github.io/ticketserf/](https://jonmusick-tech.github.io/ticketserf/). That build uses `VITE_BASE=/ticketserf/` and `VITE_DEMO=1`, so the ledger stays in the browser, card checkout is a dry-run, and no server is required. The banner reads “Demo, devnet/test only, no real money.”

A local `npm run build` still writes `app/dist`. The API, Stripe webhooks, and any mint authority stay off the static host.

Before a public repository or a public demo:

- confirm no keypair, `.env`, or ledger with personal data is committed
- keep the cluster on devnet or localnet
- replace sample emails if real people will use the demo
- have counsel read [docs/LEGAL.md](docs/LEGAL.md)

## License

MIT. See [LICENSE](LICENSE).
