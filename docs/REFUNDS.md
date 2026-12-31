# Returns and refunds

The artist or venue sets a refund policy on each event. The fan sees that policy before paying and again on the ticket.

A typical policy has three steps:

1. A full refund until a set time before the show.
2. A partial percent until a later deadline.
3. After that, no refunds. The fan can resell or transfer if the artist allows it.

The demo defaults are a full refund until 48 hours before the show, half back until 12 hours before, then none. Copper Kite is already inside the no-refund window, and that show also makes the buyer absorb card fees, so the closed policy is visible.

## Returning a ticket

The current holder taps **Return ticket** when the quote says the ticket is eligible. The ticket is voided. On chain, `return_ticket` closes the ticket account and frees the seat count so the seat can be minted again. The demo puts the seat back on the map.

A returned seat goes first to the waitlist. A sold-out show offers **Join the waitlist**. When a seat comes back, the first person still waiting is offered that seat for 15 minutes. The event page tells that person a seat opened, and tells everyone else how many people are ahead. This demo does not send email. A production host would notify the offered address in the same order. If the offer expires, the next person is offered it. When nobody is waiting, the seat returns to general sale.

The waitlist lives on the demo ledger. The program frees the seat by closing the ticket account and lowering the sold count. It does not store the waitlist itself.

Returns are blocked once the ticket is inside or out on a pass, and after the show ends. A cancelled show is different: the artist triggers a full refund for every ticket that has not already been returned.

## Who gets the money

The refund goes to the original payer, on the original method.

- A SOL purchase puts the face amount in the event escrow. The dust protocol fee goes to the treasury and is not part of the escrow. A return pays the policy amount from that escrow to the wallet that paid, even if the ticket was later claimed by a friend. Only the current holder can start the return.
- A full SOL refund returns the face amount from escrow. The dust protocol fee already went to the treasury, so the chain refund is the face price. The demo card path returns the face price plus that dust fee on a full refund, and the policy percent of the face price on a partial refund.
- After the partial-refund deadline, and only if the show was not cancelled, the artist can claim what the escrow still holds. A cancellation after that claim cannot pay from an empty vault, so the demo refuses the cancel until the refunds can be covered.
- A card purchase is refunded with the Stripe Refund API in test mode when the checkout stored a PaymentIntent and the charged amount in cents. Without those, the server logs a dry-run and still records the refund. The GitHub Pages demo records the refund in the browser ledger and does not call Stripe.

Partial refunds apply per ticket. Returning one seat from a group order leaves the other tickets alone.

## Processing fees

Card processors often keep the original processing fee when a charge is refunded. The event policy says who absorbs that fee: the artist or the buyer. The demo shows the choice on the policy. It does not invent a processor invoice. An operator who turns on Stripe test mode should store the PaymentIntent, refund in the charge currency, and disclose the fee rule before purchase.

## What the demo shows

The ticket lists the refund status: eligible, partial, paid, or closed. After a return, the original payer sees the amount that went back. The waitlist notice says how many people are ahead, or which seat was offered.
