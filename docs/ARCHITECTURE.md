# Architecture

TicketSerf is three pieces that can be run separately.

## Front end

`app/` is a Vite React site. It builds to static files and can be hosted on GitHub Pages. Hash routes keep role views working on a static host:

- `#/home` shows
- `#/event/:id` seat map and purchase
- `#/fan` tickets and the rotating gate code
- `#/artist` concert switcher, setup, duplicates, rules, passes, payouts
- `#/venue` seat maps, staff, entry counts
- `#/gate` scanner
- `#/claim/:token` friend claim

When the API is reachable, the site uses it. When it is not, the site falls back to a rehearsal ledger in the browser and says so. The GitHub Pages build sets `VITE_DEMO=1`, skips the API, uses Stripe dry-run, and shows the banner “Demo, devnet/test only, no real money.” Hash routes and a `/ticketserf/` base path keep that static host working on a phone. Pages publishes only the Actions artifact from `app/dist`. A root `.nojekyll` file keeps a branch build from treating the repository as a Jekyll site.

The site is an installable PWA. A service worker caches the shell so a loaded ticket can still draw its rotating code with the network off. The gate keeps a cached ticket list for the same reason. Checkout still needs a connection. Friend claims are described in [docs/CLAIMS.md](CLAIMS.md).

## Server

`server/` is a small Node process. It:

- serves the demo ledger,
- rate-limits requests,
- runs card checkout in Stripe test mode, or a logged dry-run if no test key is set,
- refuses to start if the configured cluster or RPC looks like mainnet.

It is meant to run on a laptop or a small host. It is not required to read the static site, but purchase and punch sync need some shared ledger.

## Program

`programs/ticketserf` is an Anchor program. It stores events, tickets, purchase tallies, gate staff, and drawing entries. Instructions cover initialize, create event, set rules, set split, set gate rules, set refund policy, unlock transfers, assign gate, mint, buy with SOL into escrow, drawing entry and award, transfer, list, resale purchase, punch, pass out, re-enter, return, cancel, refund, and escrow claim. Escrow claim splits the remaining face among the artist, venue, and promoter wallets.

The program ID in `Anchor.toml` is whatever keypair the local build generated. That keypair is gitignored. A public devnet deployment needs its own funded devnet wallet and a recorded program id.

## Authority

Event authority can be a Squads multisig vault. The demo uses a local key so the walkthrough can run unattended. Hand the authority to a vault before any real room depends on it. See the Squads documentation for vault PDAs; the program only checks that the authority signed.

## Metadata and art

Ticket art is generated in the browser from event fields. The same inputs produce the same SVG. Metadata for a production mint should be a JSON file with name, seat, event, and an image URI. Arweave or IPFS are the durable stores. For local and devnet demos, the app serves the SVG itself and does not upload fan data. Do not put emails or wallet secrets in metadata.

## Safety rails

- Cluster defaults to localnet. Mainnet markers abort the server.
- Stripe keys that are not `sk_test_` are ignored, and checkout stays in dry-run.
- Keypairs live under `.keys/` and `target/deploy/`, both gitignored.
