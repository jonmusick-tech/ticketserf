# Returns and refunds

The artist or venue sets a refund policy on each event. The fan sees that policy before paying and again on the ticket.

A typical policy has three steps:

1. A full refund until a set time before the show.
2. A partial percent until a later deadline.
3. After that, no refunds. The fan can resell or transfer if the artist allows it.

The demo defaults are a full refund until 48 hours before the show, half back until 12 hours before, then none. Copper Kite is already inside the no-refund window.

## Who covers the card processing fee

The desk picks this per event.

- A voluntary return defaults to the fan covering the fee. The refund is the policy amount minus the processing fee the card processor does not return. The ticket shows that net amount, and the fee, before the fan confirms.
- A show cancelled by the artist or venue defaults to a full refund. The artist covers the processing fee. The desk can choose otherwise, but some states require a full refund when an event is cancelled. See [docs/LEGAL.md](LEGAL.md).

The demo estimates the processing fee as 2.9% of the card charge plus $0.30, using the same pretend dollars as the seat map. A SOL return has no card processing fee. The chain refund is still the face amount from escrow.

## Returning a ticket

The current holder taps **Return ticket** when the quote says the ticket is eligible. The confirm step shows the net amount the original payer will receive, and whether the processing fee was subtracted. **Keep ticket** leaves the ticket alone. The ticket is then voided. On chain, `return_ticket` closes the ticket account and frees the seat count so the seat can be minted again. The demo puts the seat back on the map.

A returned seat goes first to the waitlist. A sold-out show offers **Join the waitlist**. When a seat comes back, the first person still waiting is offered that seat for 15 minutes. The event page tells that person a seat opened, and tells everyone else how many people are ahead. This demo does not send email. A production host would notify the offered address in the same order. If the offer expires, the next person is offered it. When nobody is waiting, the seat returns to general sale.

The waitlist lives on the demo ledger. The program frees the seat by closing the ticket account and lowering the sold count. It does not store the waitlist itself.

Returns are blocked once the ticket is inside or out on a pass, and after the show ends. A cancelled show is different: the artist triggers the cancellation refund for every ticket that has not already been returned.

## Who gets the money

The refund goes to the original payer, on the original method.

- A SOL purchase puts the face amount in the event escrow. The dust protocol fee goes to the treasury and is not part of the escrow. A return pays the policy amount from that escrow to the wallet that paid, even if the ticket was later claimed by a friend. Only the current holder can start the return.
- After the partial-refund deadline, and only if the show was not cancelled, the artist can claim what the escrow still holds. A cancellation after that claim cannot pay from an empty vault, so the demo refuses the cancel until the refunds can be covered.
- A card purchase is a Stripe Connect destination charge. The artist or venue is the connected account. The platform creates the charge and transfers the proceeds to that connected account. The artist does not send the money onward by hand.

Partial refunds apply per ticket. Returning one seat from a group order leaves the other tickets alone. Each seat is its own card charge, so each return refunds that seat.

## Stripe Connect

Card payments stay in Stripe test mode, or a logged dry-run when no test key or connected account is set. The server refuses a key that is not `sk_test_`.

The intended live shape, which this POC only models in test mode or dry-run:

1. The fan pays a destination charge. `transfer_data.destination` and `on_behalf_of` name the artist or venue connected account.
2. The connected account uses manual payouts. Funds stay held until after the event or the refund deadline, whichever is later.
3. A refund calls the Refund API with `reverse_transfer=true`. Stripe debits the connected account balance for the refund. The artist does not make a separate transfer to cover it.
4. If the fan covers the processing fee, the refund amount is reduced by that fee. If the artist covers it, the fan receives the policy amount and the fee comes out of the connected account's proceeds.

Set `STRIPE_CONNECTED_ACCOUNT` to a test connected account id only in a local `.env`. Leave it empty to keep the dry-run. The GitHub Pages demo records the refund in the browser ledger and does not call Stripe.

## What the demo shows

The ticket lists the refund status: eligible, partial, paid, or closed. Before confirm, it shows the amount the payer will receive. After a return, the original payer sees that amount. The waitlist notice says how many people are ahead, or which seat was offered. The artist desk shows when card payouts may be released.
