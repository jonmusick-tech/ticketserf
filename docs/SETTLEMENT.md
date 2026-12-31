# Settlement

Each show splits the ticket face among the artist, the venue, and the promoter. The default is 80% artist, 15% venue, and 5% promoter. The desk can change the percents. They must add up to 100%. A flat venue fee or promoter fee, if set, comes off the face first, and the percents apply to what remains.

The dust protocol fee is not part of the split. It stays the protocol fee.

## Cards

Card checkout is Stripe test mode, or a logged dry-run when no test key is set. The charge is still a Connect destination charge to the artist connected account. The server records the three shares at checkout. When `STRIPE_VENUE_ACCOUNT` and `STRIPE_PROMOTER_ACCOUNT` are test connected accounts, the server creates Connect transfers for those shares. Without those accounts, or without a test key, the transfers are a dry-run log. The artist does not wire the shares by hand. Payout release repeats the same transfer step for the face still held.

Refunds reverse the original charge, as described in [docs/REFUNDS.md](REFUNDS.md). A refunded ticket drops out of the settlement report.

## SOL

A SOL purchase still puts the face amount in the event escrow, so a refund can pay the original payer before the deadline. The program stores the three payout wallets and the three percents. After the refund deadline, `claim_escrow` splits whatever the escrow still holds:

- venue share = balance × venue percent
- promoter share = balance × promoter percent
- artist share = the remainder

The demo ledger records the same shares on each sale and shows them in the settlement report. Payout release stays blocked until after the show or the refund deadline, whichever is later.

## Report

The artist desk shows one settlement report per show: live tickets, refunded amount, and the artist, venue, and promoter shares of the face still held. The report says whether the payout is still held or has been released.

This is a proof of concept. It is not a tax filing, and it does not move real money.
