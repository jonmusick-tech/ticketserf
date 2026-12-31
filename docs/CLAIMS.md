# Group checkout and friend claims

A fan can buy more than one seat in one checkout, up to the artist's per-buyer limit. The seat map keeps a running all-in total: face plus the dust fee, times the seats selected. After one seat is picked, the map offers the open seats beside it in the same row.

Each purchased ticket stays with the buyer until a friend claims it. **Send to a friend** asks for that friend's email and creates a claim link. Until the claim lands, the buyer can still show the ticket, send the link again, or take the claim back. Taking it back closes the old link.

The friend opens the link and continues with that email. The demo opens an email soft wallet on the spot. No seed phrase, and no crypto setup. The ticket then moves to the friend's wallet.

A claim is a face-value transfer, not a resale. It uses the same transfer rules as any other move:

- blocked while the ticket is inside or out on a pass
- blocked during the door-lock window before the show
- blocked when the artist has locked transfers or the transfer window is closed
- allowed again after the event end plus grace, or after the desk unlocks transfers

The friend's wallet and identity limits still apply. A claim does not raise the artist's cap.

## Demo email

The demo does not send mail. It prints the claim link on the buyer's ticket page. The GitHub Pages demo keeps the ledger in the buyer's browser, so the friend has to open that link on the same device. The local API demo keeps one ledger on the server, so another browser on that machine can claim.

## Production email

A real room should send the claim link through a transactional email provider the operator already trusts, such as [Postmark](https://postmarkapp.com/transactional-email) or [Amazon SES](https://docs.aws.amazon.com/ses/latest/dg/Welcome.html). The message should carry the event, the seat, the claim URL, and when the link stops working. It should not carry a wallet secret, a seed phrase, or the rotating gate code.

The claim token should be unguessable, single-use, and bound to the friend's email. Resending rotates the token so an old message cannot claim the seat. The operator needs a sending domain, bounce handling, and a privacy notice for the friend's address. This proof of concept does not configure that provider.
